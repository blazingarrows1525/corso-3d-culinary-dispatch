import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = "http://127.0.0.1:3000";
const SHOT_DIR =
  "C:\\Users\\ASUS\\.gemini\\antigravity\\brain\\3a78a398-a8f6-4efe-91b9-febb0e35f9fa\\scratch";

fs.mkdirSync(SHOT_DIR, { recursive: true });

async function checkOverflow(page, label) {
  const diff = await page.evaluate(() => {
    const sw = document.documentElement.scrollWidth;
    const cw = document.documentElement.clientWidth;
    const offenders = [];
    if (sw > cw) {
      document.querySelectorAll("*").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.right > window.innerWidth + 1 || r.left < -1) {
          offenders.push(`${el.tagName}.${el.className?.toString().slice(0, 40)} right=${Math.round(r.right)}`);
        }
      });
    }
    return { diff: sw - cw, sw, cw, offenders: offenders.slice(0, 5) };
  });
  assert.equal(
    diff.diff,
    0,
    `Horizontal overflow on ${label}: scrollWidth=${diff.sw}, clientWidth=${diff.cw}, offenders=${diff.offenders.join("; ")}`
  );
}

async function runApiSecurityChecks() {
  console.log("[1/4] Running HTTP security headers & RBAC/rate-limit probes...");

  const health = await fetch(`${BASE_URL}/api/health`);
  assert.equal(health.status, 200);
  const csp = health.headers.get("content-security-policy");
  assert.ok(csp && csp.includes("default-src 'self'"), "CSP header must be active");
  assert.equal(health.headers.get("x-frame-options"), "DENY");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");

  // Unauthenticated access blocked
  const unauthOrders = await fetch(`${BASE_URL}/api/orders`);
  assert.equal(unauthOrders.status, 401);

  // Sign in as isolated sandbox customer (no hardcoded credentials)
  const loginRes = await fetch(`${BASE_URL}/api/auth/demo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "customer" }),
  });
  assert.equal(loginRes.status, 200);
  const setCookies = loginRes.headers.getSetCookie
    ? loginRes.headers.getSetCookie()
    : [loginRes.headers.get("set-cookie") || ""];
  assert.ok(setCookies.some((c) => c.includes("HttpOnly")), "Session cookie must be HttpOnly");
  const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");

  // Sandbox customer RBAC denied on ops & stage transition & real seeded order
  const opsDenied = await fetch(`${BASE_URL}/api/ops/overview`, {
    headers: { Cookie: cookieHeader },
  });
  assert.equal(opsDenied.status, 403);

  const realOrdDenied = await fetch(`${BASE_URL}/api/orders/ORD-2026-9041`, {
    headers: { Cookie: cookieHeader },
  });
  assert.equal(realOrdDenied.status, 403);

  const transitionDenied = await fetch(
    `${BASE_URL}/api/orders/ORD-2026-9041/transition`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({ targetStage: "DELIVERED" }),
    }
  );
  assert.equal(transitionDenied.status, 403);

  // Brute force rate limit verification (10 per 5 min per IP+email)
  let hit429 = false;
  for (let i = 0; i < 12; i += 1) {
    const r = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "bruteforce-target@corso.delivery",
        password: "WrongPassword123",
      }),
    });
    if (r.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true, "Rate limiter must return 429 on repeated brute-force login attempts");
  // ML Gates API & SEO endpoints verification
  const mlGet = await fetch(`${BASE_URL}/api/ml/gates`);
  assert.equal(mlGet.status, 200);
  const mlReport = await mlGet.json();
  assert.equal(mlReport.gates.length, 7);
  assert.equal(
    mlReport.gates.every((g) => g.passed === true),
    true,
    "All 7 ML gates must report passed=true"
  );
  assert.equal(mlReport.runtimeIntegrityOk, true, "Canonical ML SHA-256 verification must pass");

  const mlOod = await fetch(`${BASE_URL}/api/ml/gates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetTempC: 64,
      distanceKm: 2.8,
      courierSpeedKmh: 26,
      ambientTempC: 16,
      thermalVaultUpgrade: true,
      prepWaitMin: 6,
      maxTiltDeg: 1.4,
      gForcePeak: 1.05,
      district: "Bronx",
    }),
  });
  assert.equal(mlOod.status, 200);
  assert.equal((await mlOod.json()).inference.overallGateDecision, "BLOCK");

  const mlShock = await fetch(`${BASE_URL}/api/ml/gates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetTempC: 64,
      distanceKm: 2.5,
      courierSpeedKmh: 28,
      ambientTempC: 18,
      thermalVaultUpgrade: true,
      prepWaitMin: 5,
      maxTiltDeg: 18.5,
      gForcePeak: 2.85,
      district: "Tribeca",
    }),
  });
  assert.equal(mlShock.status, 200);
  const shockJson = await mlShock.json();
  assert.equal(shockJson.inference.overallGateDecision, "BLOCK");

  const [sitemapRes, robotsRes, feedRes] = await Promise.all([
    fetch(`${BASE_URL}/sitemap.xml`),
    fetch(`${BASE_URL}/robots.txt`),
    fetch(`${BASE_URL}/feed.xml`),
  ]);
  assert.equal(sitemapRes.status, 200);
  assert.equal(robotsRes.status, 200);
  assert.equal(feedRes.status, 200);

  console.log("  -> Security headers, RBAC (401/403), 429 rate-limit, ML Gates API, and SEO routes verified!");
}

async function runBrowserE2E() {
  console.log("[2/4] Launching Chromium via Playwright...");
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Live 3D Landing Page
    console.log("[3/4] Testing 3D Live Landing Page, Marketplace, Checkout, 3D Evidence, AI & Human Chat, Ops...");
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(900);
    await checkOverflow(page, "Landing Desktop 1440px");
    await page.screenshot({ path: path.join(SHOT_DIR, "00-landing-hero-top.png") });

    const initialCanvasCount = await page.locator("canvas").count();
    assert.equal(initialCanvasCount, 0, `Expected poster-first landing page with 0 initial WebGL canvases, got ${initialCanvasCount}`);
    const heroPoster = page.getByAltText(/CORSO 3D studio tonkotsu specimen/i);
    await heroPoster.waitFor({ state: "visible", timeout: 5000 });

    await page.getByRole("button", { name: "Dish Craft" }).click();
    await page.waitForTimeout(700);
    const activeHeroCanvas = await page.locator("canvas").count();
    assert.equal(activeHeroCanvas, 1, `Expected 1 live WebGL canvas after Hero activation, got ${activeHeroCanvas}`);

    await page.getByRole("button", { name: "Explode Layers" }).click();
    await page.waitForTimeout(700);
    const spotlightCanvasCount = await page.locator("canvas").count();
    assert.ok(spotlightCanvasCount <= 1, `Expected <= 1 live WebGL canvas per viewport, got ${spotlightCanvasCount}`);
    await page.screenshot({ path: path.join(SHOT_DIR, "01-landing-desktop.png") });

    // 2. Explore & 3D Dish Inspector -> Add to Pod (select Kurogane Ramen $22.50 so CORSO3D applies cleanly)
    await page.goto(`${BASE_URL}/explore`, { waitUntil: "networkidle" });
    await checkOverflow(page, "Explore Desktop 1440px");
    await page.getByRole("searchbox", { name: /Search dishes/i }).fill("Kurogane Black Garlic");
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: /Inspect 3D/i }).first().click();
    await page.waitForTimeout(700);
    await page.getByRole("button", { name: /Explode 3D Layers/i }).click();
    await page.waitForTimeout(400);
    await page.getByTestId("dish-xray-toggle").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOT_DIR, "02-explore-3d-modal.png") });
    await page.getByTestId("dish-xray-toggle").click();
    await page.getByRole("button", { name: /Add to Pod/i }).click();
    await page.waitForTimeout(300);

    // 3. Checkout (Sign in Sandboxed Demo Customer, apply CORSO3D, place order)
    await page.getByRole("link", { name: /Proceed to Secure Checkout/i }).click();
    await page.waitForURL(/\/checkout/, { timeout: 10000 });
    await page.waitForLoadState("networkidle");
    await checkOverflow(page, "Checkout Desktop 1440px");
    const demoBtn = page.getByRole("button", { name: /1-Click Demo Customer/i });
    await demoBtn.waitFor({ state: "visible", timeout: 10000 });
    await demoBtn.click();
    await demoBtn.waitFor({ state: "detached", timeout: 15000 });
    await page.getByPlaceholder(/Promo/i).fill("CORSO3D");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOT_DIR, "03-checkout-desktop.png") });
    await page.getByRole("button", { name: /Place Encrypted Order/i }).click();
    await page.waitForURL(/\/orders\/ORD-/, { timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const newOrderUrl = page.url();
    console.log("  -> Placed real encrypted order:", newOrderUrl);

    // Advance newly placed sandbox order via Live Dispatch Twin button and inspect 4 3D views + scrubber
    await page.getByRole("button", { name: /Advance Next Stage/i }).click();
    await page.waitForTimeout(700);
    const bodyText = await page.locator("body").innerText();
    assert.ok(bodyText.includes("CONFIRMED"), "Order should advance to CONFIRMED via live dispatch twin");

    await page.waitForTimeout(600);
    await checkOverflow(page, "Order Tracker Desktop 1440px");
    const mlBanner = page.getByTestId("order-ml-summary");
    await mlBanner.waitFor({ state: "visible", timeout: 8000 });
    await page.getByRole("button", { name: /3D Urban Route/i }).click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Verify Live/i }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOT_DIR, "04-tracker-route-3d.png") });

    await page.getByRole("button", { name: /3D Thermal & Tilt Graph/i }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SHOT_DIR, "05-tracker-thermal-3d.png") });

    await page.getByRole("button", { name: /3D Vault & Dish/i }).click();
    await page.waitForTimeout(800);

    await page.getByRole("button", { name: /3D LiDAR Drop-Zone/i }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SHOT_DIR, "06-tracker-pod-3d.png") });

    // 5. Dual AI + Human Support Chat
    await page.goto(`${BASE_URL}/support`, { waitUntil: "networkidle" });
    await checkOverflow(page, "Support Hub Desktop 1440px");
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/chat/ai") && r.status() === 200),
      page.getByRole("button", { name: "Where is my order & temp?" }).click(),
    ]);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/chat/threads/") && r.status() === 201),
      page.getByRole("button", { name: /Escalate to Human/i }).first().click(),
    ]);
    const humanInput = page.getByPlaceholder(/Message human specialist/i);
    await humanInput.waitFor({ state: "visible", timeout: 10000 });
    await humanInput.fill("Can Marco confirm the marble pillar shelf?");
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/messages") && r.status() === 201),
      page.getByRole("button", { name: "Send message" }).click(),
    ]);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/chat/threads/") && r.status() === 200),
      page.getByRole("button", { name: /Simulate Agent Reply/i }).click(),
    ]);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOT_DIR, "07-support-dual-chat.png") });

    // 6. Agent Console RBAC wall (no 1-click admin/agent backdoor) + Ops Sandbox Courier (/ops) + Security (/security)
    await page.goto(`${BASE_URL}/agent-console`, { waitUntil: "networkidle" });
    const agentBackdoorCount = await page.getByRole("button", { name: /1-Click Sign In as Support Agent/i }).count();
    assert.equal(agentBackdoorCount, 0, "Agent Console must NOT offer a 1-click staff backdoor");
    await checkOverflow(page, "Agent Console RBAC Wall Desktop 1440px");
    await page.screenshot({ path: path.join(SHOT_DIR, "08-agent-console.png") });

    await page.goto(`${BASE_URL}/ops`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Try Sandboxed Courier Dispatch Demo/i }).click();
    await page.waitForTimeout(900);
    await checkOverflow(page, "Ops 3D Observatory Desktop 1440px");
    await page.screenshot({ path: path.join(SHOT_DIR, "09-ops-3d-observatory.png") });

    await page.goto(`${BASE_URL}/security`, { waitUntil: "networkidle" });
    await checkOverflow(page, "Security Vault Desktop 1440px");

    // 6b. ML Gates Observatory (/ml-gates) SSR + Conformal + Drop Shock + OOD Stress Simulator
    await page.goto(`${BASE_URL}/ml-gates`, { waitUntil: "networkidle" });
    await page.getByTestId("gate-GATE_1_DATA_LEAKAGE").waitFor({ state: "visible", timeout: 10000 });
    await page.getByTestId("gate-GATE_7_CONFORMAL_COVERAGE").waitFor({ state: "visible", timeout: 5000 });
    await checkOverflow(page, "ML Gates Desktop 1440px");
    await page.getByRole("button", { name: /Out-of-Distribution Zone/i }).click();
    await page.waitForTimeout(450);
    assert.equal((await page.getByTestId("stress-verdict").innerText()).trim(), "BLOCK", "OOD district should trigger BLOCK verdict");
    await page.getByRole("button", { name: /Drop Shock \/ Tamper/i }).click();
    await page.waitForTimeout(450);
    const verdict = await page.getByTestId("stress-verdict").innerText();
    assert.equal(verdict.trim(), "BLOCK", "Drop Shock preset should trigger BLOCK verdict");
    await page.screenshot({ path: path.join(SHOT_DIR, "12-ml-gates-observatory.png") });

    // 7. Mobile Narrow Width Audit (390px) across all key routes (using own sandbox order URL)
    console.log("[4/4] Running Mobile 390px Horizontal Overflow & Visual Check...");
    const ownOrderPath = new URL(newOrderUrl).pathname;
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ["/", "/explore", "/ml-gates", ownOrderPath, "/support", "/ops", "/security"]) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      await checkOverflow(page, `Mobile 390px ${route}`);
      if (route === "/") {
        await page.screenshot({ path: path.join(SHOT_DIR, "10-landing-mobile.png") });
      }
      if (route === ownOrderPath) {
        await page.screenshot({ path: path.join(SHOT_DIR, "11-tracker-mobile.png") });
      }
    }

    assert.equal(consoleErrors.length, 0, `Console errors found: ${consoleErrors.join(" | ")}`);
    assert.equal(pageErrors.length, 0, `Uncaught page errors found: ${pageErrors.join(" | ")}`);
    console.log("  -> All E2E browser journeys, WebGL 3D canvases, 0px overflow gates, and zero runtime errors PASSED!");
  } finally {
    await browser.close();
  }
}

await runApiSecurityChecks();
await runBrowserE2E();
