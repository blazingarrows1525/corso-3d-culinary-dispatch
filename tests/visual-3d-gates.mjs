import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const PORT = process.env.PROBE_PORT || "3000";
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SHOT_DIR =
  "C:\\Users\\ASUS\\.gemini\\antigravity\\brain\\3a78a398-a8f6-4efe-91b9-febb0e35f9fa\\scratch";

fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist"],
});

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const jsChunks = [];
  page.on("response", async (res) => {
    const url = res.url();
    if (url.includes("/_next/static/chunks/") && url.endsWith(".js")) {
      const txt = await res.text().catch(() => "");
      jsChunks.push({
        url: url.split("/").pop(),
        hasThree:
          txt.includes("WebGLRenderer") ||
          txt.includes("RoomEnvironment") ||
          txt.includes("GLTFLoader"),
      });
    }
  });

  await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
  const initialThree = jsChunks.filter((c) => c.hasThree);
  assert.equal(
    initialThree.length,
    0,
    `Three.js leaked into initial / JS: ${initialThree.map((x) => x.url).join(", ")}`
  );
  assert.equal(await page.locator("canvas").count(), 0, "Expected 0 canvases on initial /");

  // Activate Hero 3D
  await page.getByRole("button", { name: "Dish Craft" }).click();
  await page.waitForTimeout(900);
  assert.equal(await page.locator("canvas").count(), 1, "Expected 1 canvas after Hero 3D activation");
  assert.ok(
    jsChunks.some((c) => c.hasThree),
    "Expected lazy Three.js chunk to load on interaction"
  );

  const heroRegion = page.locator('[role="region"][aria-describedby]').first();
  await heroRegion.waitFor({ state: "visible", timeout: 5000 });
  const heroDescId = await heroRegion.getAttribute("aria-describedby");
  const heroDescText = await page.locator(`#${heroDescId}`).innerText();
  assert.ok(heroDescText.includes("Kurogane"), `Unexpected hero aria-describedby: ${heroDescText}`);

  // Test keyboard orbit keys
  await heroRegion.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("+");
  await page.keyboard.press("0");

  // Inject RAF counter AFTER first interaction & verify 0 frames when scrolled offscreen or hidden
  await page.evaluate(() => {
    window.__rafCalls = 0;
    const orig = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      window.__rafCalls += 1;
      return orig(cb);
    };
  });

  // Scroll to a region with no live 3D (past the Kitchen-to-Doorstep story,
  // whose own sticky scene is meant to render while it is on screen).
  await page.evaluate(() => {
    const story = document.querySelector('section[aria-label^="Kitchen to doorstep"]');
    const y = story ? story.offsetTop + story.offsetHeight + 400 : 2600;
    window.scrollTo({ top: y, behavior: "instant" });
  });
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    window.__rafCalls = 0;
  });
  await page.waitForTimeout(700);
  const offscreenFrames = await page.evaluate(() => window.__rafCalls);
  assert.equal(offscreenFrames, 0, `Expected 0 RAF frames when scrolled offscreen, got ${offscreenFrames}`);

  // Scroll back up cleanly, activate Spotlight 3D, check max 1 WebGL context
  await page.evaluate(() => window.scrollTo(0, 950));
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Explode Layers" }).click();
  await page.waitForTimeout(800);
  assert.equal(await page.locator("canvas").count(), 1, "Expected Hero evicted -> 1 live WebGL context");

  // Check Explore page posters + modal GLTF dishes
  await page.goto(`${BASE_URL}/explore`, { waitUntil: "networkidle" });
  assert.equal(await page.locator("canvas").count(), 0, "Expected 0 WebGL canvases on /explore grid");
  await page.screenshot({ path: path.join(SHOT_DIR, "13-explore-cards.png") });

  // Open 3D Inspector Modal for 2 different model types (Pizza + Burger)
  await page.getByRole("searchbox", { name: /Search dishes/i }).fill("Vulcano");
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: /Inspect 3D/i }).first().click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOT_DIR, "14-pizza-modal.png") });

  await page.goto(`${BASE_URL}/explore`, { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: /Search dishes/i }).fill("Wagyu Smash");
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: /Inspect 3D/i }).first().click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOT_DIR, "15-burger-modal.png") });

  // Check Ops geographic lat/lng observatory
  await page.goto(`${BASE_URL}/ops`, { waitUntil: "networkidle" });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/ops/overview") && r.status() === 200, {
      timeout: 20000,
    }),
    page.getByRole("button", { name: /Try Sandboxed Courier Dispatch Demo/i }).click(),
  ]);
  const opsRegion = page.locator('[aria-label="3D Geographic District Operations Map"][aria-describedby]');
  await opsRegion.waitFor({ state: "visible", timeout: 12000 });
  await page.waitForTimeout(900);
  const opsDescId = await opsRegion.getAttribute("aria-describedby");
  const opsDescText = await page.locator(`#${opsDescId}`).innerText();
  assert.ok(opsDescText.includes("40.7"), `Expected geographic lat/lng summary, got: ${opsDescText}`);
  await page.screenshot({ path: path.join(SHOT_DIR, "16-ops-geo-live.png") });

  // Check Restaurant 390px mobile zero overflow
  const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mPage = await mCtx.newPage();
  await mPage.goto(`${BASE_URL}/restaurants/kurogane-ramen-lab`, { waitUntil: "networkidle" });
  const restOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(restOverflow, 0, `Expected 0px overflow on mobile restaurant page, got ${restOverflow}`);
  await mPage.screenshot({ path: path.join(SHOT_DIR, "17-restaurant-mobile.png") });

  console.log("[PASS] G8 & G9 3D/Accessibility Runtime Probes ALL PASSED!");
} finally {
  await browser.close();
}
