/**
 * Runs browser suites against the production build, each with its own server and its own empty
 * database, so they can run together and never touch real data.
 *
 *   npm run build && npm run test:browser            every suite, two at a time
 *   npm run test:browser -- e2e                      just one
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const SUITES = { e2e: "tests/e2e-verify.mjs", "3d": "tests/visual-3d-gates.mjs", attacks: "tests/security-exploits-baseline.mjs" };
const AT_ONCE = 2;

const asked = process.argv.slice(2);
const queue = asked.length ? asked : Object.keys(SUITES);
const unknown = queue.find((name) => !SUITES[name]);
if (unknown) throw new Error(`No suite called "${unknown}". Try ${Object.keys(SUITES).join(", ")}.`);

const work = fs.mkdtempSync(path.join(os.tmpdir(), "corso-browser-"));
const next = path.join("node_modules", "next", "dist", "bin", "next");

/** A port nobody on this machine is using, not even on another address. */
const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

async function run(name) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [next, "start", "-p", String(port)], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: "",
      POSTGRES_URL: "",
      CORSO_DB_PATH: path.join(work, `${name}.db`),
      CORSO_SESSION_SECRET: crypto.randomBytes(32).toString("hex"),
      CORSO_EVIDENCE_SECRET: crypto.randomBytes(32).toString("hex"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  for (const s of [server.stdout, server.stderr]) s.on("data", (d) => (log += d));
  try {
    const giveUp = Date.now() + 60_000;
    while (!(await fetch(`${url}/api/health`).then((r) => r.ok, () => false))) {
      if (Date.now() > giveUp || server.exitCode !== null) throw new Error(`The server for ${name} did not start.\n${log.slice(-1500)}`);
      await new Promise((r) => setTimeout(r, 250));
    }
    const code = await new Promise((resolve) => {
      spawn(process.execPath, [SUITES[name]], { env: { ...process.env, CORSO_BASE_URL: url }, stdio: "inherit" }).on("close", resolve);
    });
    if (code !== 0 && /error/i.test(log)) console.log(`--- ${name} server ---\n${log.slice(-1500)}`);
    return code === 0;
  } finally {
    server.kill();
    await new Promise((r) => (server.exitCode === null && server.signalCode === null ? server.once("close", r) : r()));
  }
}

const results = [];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) results.push([job, await run(job).catch((e) => (console.error(e.message), false))]);
  })
);
fs.rmSync(work, { recursive: true, force: true });
for (const [name, ok] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
process.exitCode = results.every(([, ok]) => ok) ? 0 : 1;
