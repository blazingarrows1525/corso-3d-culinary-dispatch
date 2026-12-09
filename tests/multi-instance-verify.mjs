import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

const URL_A = "http://127.0.0.1:3001";
const URL_B = "http://127.0.0.1:3002";

function extractCookies(res) {
  const raw = res.headers.getSetCookie
    ? res.headers.getSetCookie()
    : [res.headers.get("set-cookie") || ""].filter(Boolean);
  return raw.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
}

function startServer(port) {
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: "production", CORSO_DB_PATH: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (d) => {
    logs += d.toString();
  });
  child.stderr.on("data", (d) => {
    logs += d.toString();
  });
  return { child, getLogs: () => logs };
}

async function waitForHealth(baseUrl) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.status === 200) {
        return await res.json();
      }
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

async function clearTestRateLimits() {
  const { getDb } = await import("../src/lib/db");
  const db = await getDb();
  await db.run(`DELETE FROM rate_limits WHERE key LIKE 'login%' OR key LIKE 'register%' OR key LIKE 'demo%'`);
}

async function closeDbClient() {
  try {
    const { getDb } = await import("../src/lib/db");
    const db = await getDb();
    await db.close();
  } catch {
    // ignore
  }
}

async function runMultiInstanceVerification() {
  assert.ok(
    process.env.DATABASE_URL?.startsWith("postgres"),
    "DATABASE_URL in .env.local must point to Postgres for multi-instance verification"
  );

  await clearTestRateLimits();

  const srvA = startServer(3001);
  const srvB = startServer(3002);

  try {
    const [healthA, healthB] = await Promise.all([
      waitForHealth(URL_A),
      waitForHealth(URL_B),
    ]);
    assert.equal(healthA.dialect, "postgres", "Server A must connect to Postgres");
    assert.equal(healthB.dialect, "postgres", "Server B must connect to Postgres");
    console.log(`[PASS] Both servers booted cleanly against Neon Postgres (A=${healthA.restaurants}, B=${healthB.restaurants})`);

    // 1. Register on Server A -> verify active on Server B -> Logout on Server A -> verify 401 on Server B
    const uniqueEmail = `multi-${Date.now()}@example.com`;
    const regRes = await fetch(`${URL_A}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: uniqueEmail,
        password: "MultiInstance!2026",
        name: "Cross Instance Tester",
      }),
    });
    assert.equal(regRes.status, 201, "Register on instance A must succeed");
    const sessionCookie = extractCookies(regRes);
    assert.ok(sessionCookie.includes("corso_session="));

    const meOnB = await fetch(`${URL_B}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(meOnB.status, 200, "Session created on A must authenticate immediately on B");
    const meData = await meOnB.json();
    assert.equal(meData.user.email, uniqueEmail);

    const logoutOnA = await fetch(`${URL_A}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    assert.equal(logoutOnA.status, 200);

    const replayMeOnB = await fetch(`${URL_B}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(replayMeOnB.status, 200);
    const replayMeJson = await replayMeOnB.json();
    assert.equal(replayMeJson.user, null, "Revoked session must resolve user=null on instance B /api/auth/me");
    const replayOrdersOnB = await fetch(`${URL_B}/api/orders`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(replayOrdersOnB.status, 401, "Revoked session must return 401 on protected routes on instance B");
    console.log("[PASS] G4: Session revocation on Instance A immediately invalidates cookie replay on Instance B (/api/auth/me -> user:null, /api/orders -> 401)");

    // 2. Cross-instance SSE realtime delivery via Postgres LISTEN/NOTIFY
    const sbxRes = await fetch(`${URL_A}/api/auth/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "customer" }),
    });
    assert.equal(sbxRes.status, 200);
    const sbxCookie = extractCookies(sbxRes);
    const ordersList = await (
      await fetch(`${URL_A}/api/orders`, { headers: { Cookie: sbxCookie } })
    ).json();
    const sbxOrderId = ordersList.orders[0].id;

    const sseAbort = new AbortController();
    const sseRes = await fetch(`${URL_B}/api/orders/${sbxOrderId}/stream`, {
      headers: { Cookie: sbxCookie, Accept: "text/event-stream" },
      signal: sseAbort.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();

    let sseBuffer = "";
    const readUntilContains = async (needle, timeoutMs) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (sseBuffer.includes(needle)) return true;
        const chunkPromise = reader.read();
        const timerPromise = new Promise((_, rej) =>
          setTimeout(() => rej(new Error(`Timeout waiting for SSE substring: ${needle}`)), Math.max(100, deadline - Date.now()))
        );
        const { value, done } = await Promise.race([chunkPromise, timerPromise]);
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        if (sseBuffer.includes(needle)) return true;
      }
      throw new Error(`Did not observe SSE frame matching ${needle}. Buffer:\n${sseBuffer.slice(0, 500)}`);
    };

    await readUntilContains(`"status":"IN_TRANSIT"`, 4000);

    const mutateStart = Date.now();
    const stepRes = await fetch(`${URL_A}/api/orders/${sbxOrderId}/simulate-step`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sbxCookie },
      body: JSON.stringify({}),
    });
    assert.equal(stepRes.status, 200, "Simulate step on instance A must succeed");

    await readUntilContains(`"status":"ARRIVING"`, 4000);
    const latencyMs = Date.now() - mutateStart;
    sseAbort.abort();
    console.log(`[PASS] G5: SSE connected to Instance B received Postgres NOTIFY update from Instance A in ${latencyMs}ms`);

    // 3. Shared DB rate limiting across instances even when rotating X-Forwarded-For
    let hit429 = false;
    for (let i = 0; i < 16; i += 1) {
      const targetUrl = i % 2 === 0 ? URL_A : URL_B;
      const res = await fetch(`${targetUrl}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": `198.51.100.${10 + i}`,
        },
        body: JSON.stringify({
          email: `rl-cross-${Date.now()}@example.com`,
          password: "WrongPassword!99",
        }),
      });
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, "Rate limit state must be shared across Instance A and Instance B despite XFF rotation");
    console.log("[PASS] G2/G4: Shared Postgres rate limit enforced across Instances A & B despite rotating X-Forwarded-For");
  } catch (err) {
    console.error("[FAIL] Multi-instance verification failed:", err);
    console.error("--- Server A Logs ---\n", srvA.getLogs().slice(-1500));
    console.error("--- Server B Logs ---\n", srvB.getLogs().slice(-1500));
    process.exitCode = 1;
  } finally {
    srvA.child.kill("SIGTERM");
    srvB.child.kill("SIGTERM");
    await clearTestRateLimits().catch(() => {});
    await closeDbClient();
  }
}

await runMultiInstanceVerification();
