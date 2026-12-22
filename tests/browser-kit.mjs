/** Shared by the browser suites: where the site is, how Chrome starts, and the checks every page gets. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

export const BASE_URL = process.env.CORSO_BASE_URL || "http://127.0.0.1:3000";
const SHOTS = process.env.CORSO_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "corso-shots-"));
fs.mkdirSync(SHOTS, { recursive: true });

/** Chrome on the real GPU, or on the software rasteriser that must fall back to photographs. */
export const launch = (gpu = true) =>
  chromium.launch({
    channel: "chrome",
    args: gpu
      ? ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])]
      : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

/** A page that remembers everything that went wrong on it. */
export async function openPage(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`${page.url()}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${page.url()}: ${m.text()}`));
  return { context, page, problems };
}

export const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
export const shotDir = SHOTS;

export async function assertFits(page, label) {
  const wide = await page.evaluate(() => {
    const extra = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (extra <= 0) return null;
    const out = [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > innerWidth + 1);
    return `${extra}px too wide, from ${out.slice(0, 4).map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`).join("; ")}`;
  });
  assert.equal(wide, null, `${label}: ${wide}`);
}

/** Runs named lanes side by side and reports each one as it ends, not just the first failure. */
export async function runLanes(title, lanes, limitMs = 150_000) {
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 1000);
  const passed = await Promise.all(
    Object.entries(lanes).map(async ([name, lane]) => {
      let timer;
      const late = new Promise((_, no) => (timer = setTimeout(() => no(new Error(`Still running after ${limitMs / 1000} s`)), limitMs)));
      try {
        await Promise.race([lane(), late]);
        console.log(`[PASS] ${name} (${seconds()} s)`);
        return true;
      } catch (e) {
        console.log(`[FAIL] ${name} (${seconds()} s)\n${e.stack ?? e}`);
        return false;
      } finally {
        clearTimeout(timer);
      }
    })
  );
  console.log(`${title}: ${passed.filter(Boolean).length} of ${passed.length} passed. Pictures in ${SHOTS}`);
  if (!passed.every(Boolean)) process.exitCode = 1;
}
