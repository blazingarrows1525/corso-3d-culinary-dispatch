/**
 * What the 3D is allowed to cost, and what replaces it when it cannot run.
 * Needs a real GPU for the first two lanes. Start it through `npm run test:browser`.
 */
import assert from "node:assert/strict";
import { BASE_URL, launch, openPage, runLanes, shot } from "./browser-kit.mjs";

const MAX_LIVE = 2;
/** Shaders are built in the background. When they were not, the page stood still for 1.7 seconds. */
const MAX_FREEZE_MS = 600;

/** Counts live WebGL contexts, animation frames and freezes from inside the page, before any site code runs. */
const PROBE = () => {
  const live = new Set();
  window.__peak = 0;
  window.__frames = 0;
  window.__freeze = 0;
  new PerformanceObserver((list) => {
    for (const task of list.getEntries()) window.__freeze = Math.max(window.__freeze, Math.round(task.duration));
  }).observe({ entryTypes: ["longtask"] });
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const gl = original.call(this, type, ...rest);
    if (gl && String(type).startsWith("webgl") && this.isConnected) {
      live.add(this);
      window.__peak = Math.max(window.__peak, [...live].filter((c) => c.isConnected).length);
    }
    return gl;
  };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    window.__frames += 1;
    return raf(cb);
  };
};

const framesIn = async (page, ms) => {
  await page.evaluate(() => (window.__frames = 0));
  await page.waitForTimeout(ms);
  return page.evaluate(() => window.__frames);
};
const assertSmooth = async (page, label) => {
  const ms = await page.evaluate(() => window.__freeze);
  assert.ok(ms <= MAX_FREEZE_MS, `${label} froze the page for ${ms} ms`);
};
/** Which ends of the route are on screen, clear of the edges of the map. */
const endsInView = (page) =>
  page.evaluate(() => {
    const map = document.querySelector(".city-map").getBoundingClientRect();
    return [...document.querySelectorAll(".city-pin")]
      .filter((pin) => {
        const box = pin.querySelector("span").getBoundingClientRect();
        return getComputedStyle(pin).opacity === "1" && box.left >= map.left && box.right <= map.right && box.bottom <= map.bottom;
      })
      .map((pin) => pin.innerText.trim())
      .sort();
  });
const scrollTo = (page, selector, offset = 0) =>
  page.evaluate(([s, o]) => {
    const el = document.querySelector(s);
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + o, behavior: "instant" });
  }, [selector, offset]);

function watchForThree(page) {
  const found = [];
  page.on("response", async (res) => {
    if (!/\/_next\/static\/.*\.js/.test(res.url())) return;
    const code = await res.text().catch(() => "");
    if (code.includes("WebGLRenderer")) found.push(res.url().split("/").pop());
  });
  return found;
}

async function landing(browser) {
  const html = await (await fetch(BASE_URL)).text();
  assert.doesNotMatch(html, /<canvas/, "The server sends photographs, never an empty canvas");

  const { context, page, problems } = await openPage(browser);
  await page.addInitScript(PROBE);
  const three = watchForThree(page);
  let reports = 0;
  page.on("request", (req) => (reports += req.url().endsWith("/api/telemetry/frontend") ? 1 : 0));
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  assert.deepEqual(three, [], "three.js must not be part of the first load");

  // The hero is a photograph first; the lens arrives on top of it.
  await page.locator(".hero canvas").waitFor();
  assert.deepEqual(three, [], "The photo lens runs without three.js");
  await page.waitForTimeout(1200);
  const hero = page.getByRole("group", { name: /^Heat view of/ }).first();
  const describedBy = await hero.getAttribute("aria-describedby");
  assert.ok((await page.locator(`[id="${describedBy}"]`).innerText()).length > 20, "The lens needs a written description");
  const reading = () => page.locator(".hero-scale-mark").innerText();
  await hero.focus();
  const before = await reading();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(700);
  assert.notEqual(await reading(), before, "Arrow keys must move the lens");

  await scrollTo(page, "#journey", 900);
  await page.locator("#journey canvas").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(2500);
  assert.ok(three.length > 0, "The city brings three.js with it");
  await assertSmooth(page, "The journey");
  await shot(page, "3d-journey");

  await scrollTo(page, ".counter");
  await page.locator(".counter canvas").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  await assertSmooth(page, "The counter");
  await shot(page, "3d-counter");

  // The footer has nothing that moves, so nothing may be drawn.
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(900);
  assert.equal(await framesIn(page, 800), 0, "Scenes out of view must stop drawing");

  await scrollTo(page, ".hero");
  await page.waitForTimeout(1500);
  const peak = await page.evaluate(() => window.__peak);
  assert.ok(peak <= MAX_LIVE, `At most ${MAX_LIVE} live 3D views, saw ${peak}`);
  // The moving temperature marker once sent a report on every frame.
  assert.ok(reports >= 1 && reports <= 5, `A visit sends a handful of usage reports, saw ${reports}`);
  assert.deepEqual(problems, []);
  await context.close();
}

async function map(browser) {
  const { context, page, problems } = await openPage(browser);
  await page.addInitScript(PROBE);
  await page.goto(`${BASE_URL}/auth`);
  await page.getByRole("button", { name: /As a customer/ }).click();
  await page.waitForURL(/\/orders/);
  await page.getByRole("link", { name: "Follow it" }).first().click();
  // Pressed while the city is still loading, so it has to be remembered.
  await page.getByRole("button", { name: "Ride along" }).click();
  await page.locator(".city-map[data-state=live]").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  assert.ok((await endsInView(page)).length < 2, "Riding along must bring the camera down into the street");
  await page.getByRole("button", { name: "Whole route" }).click();
  await page.waitForTimeout(3000);
  assert.deepEqual(await endsInView(page), ["Kurogane Ramen Lab", "Your door"], "The whole route has to show both ends");
  const region = page.getByRole("region", { name: "Your delivery on a 3D map" });
  await region.locator("canvas").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3500);
  await assertSmooth(page, "Opening a delivery");
  await region.focus();
  const still = await region.screenshot();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(900);
  assert.ok(!still.equals(await region.screenshot()), "Arrow keys must turn the map");
  await shot(page, "3d-map-turned");

  const orderUrl = page.url();

  // Many dishes, one pointer: opening several photos may never pile up contexts.
  await page.goto(`${BASE_URL}/explore`);
  assert.equal(await page.locator("canvas").count(), 0, "The menu opens as plain photographs");
  const photos = page.locator("article .photo-lens");
  for (let i = 0; i < 5; i += 1) {
    await photos.nth(i).scrollIntoViewIfNeeded();
    await photos.nth(i).hover();
    await page.waitForTimeout(450);
  }
  const peak = await page.evaluate(() => window.__peak);
  assert.ok(peak >= 1 && peak <= MAX_LIVE, `Between 1 and ${MAX_LIVE} live photo lenses, saw ${peak}`);

  // Opening a dish and asking for the heat view has to answer promptly.
  await page.getByRole("button", { name: "Kurogane Black Garlic Tonkotsu", exact: true }).click();
  await page.getByRole("button", { name: "Heat", exact: true }).click();
  const asked = Date.now();
  await page.locator('dialog .photo-lens[data-live="true"], [role="dialog"] .photo-lens[data-live="true"]').waitFor({ timeout: 10_000 });
  const waited = Date.now() - asked;
  await page.waitForTimeout(1500);
  await shot(page, "3d-dish-heat");
  assert.ok(waited < 3000, `The heat view took ${waited} ms to appear`);
  console.log(`       heat view in an opened dish: ${waited} ms`);

  // The same delivery on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(orderUrl);
  await page.locator(".city-map[data-state=live]").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  await shot(page, "3d-map-phone");
  assert.deepEqual(await endsInView(page), ["Kurogane Ramen Lab", "Your door"], "The whole route has to fit a phone too");
  assert.deepEqual(problems, []);
  await context.close();
}

/** The landing page for someone whose graphics card, settings or eyes ask for less. */
async function without(browser, { options = {}, prepare, check }) {
  const { context, page, problems } = await openPage(browser, options);
  await page.addInitScript(PROBE);
  if (prepare) await page.addInitScript(prepare);
  await page.goto(BASE_URL, { waitUntil: "load" });
  await page.waitForTimeout(3000);
  await check(page);
  assert.deepEqual(problems, []);
  await context.close();
}

const photographsOnly = (name) => async (page) => {
  assert.equal(await page.locator("canvas").count(), 0, "Photographs only");
  const loaded = await page.locator(".hero img").evaluate((img) => img.complete && img.naturalWidth > 0);
  assert.ok(loaded, "The hero photograph must be there");
  await scrollTo(page, "#journey", 900);
  await page.waitForTimeout(1500);
  assert.equal(await page.locator("canvas").count(), 0, "The journey falls back to a photograph");
  assert.ok(await page.locator("#journey img").first().isVisible());
  assert.ok(await page.locator(".journey-card").first().innerText(), "The story still reads as text");
  await shot(page, name);
};

const [gpu, software] = await Promise.all([launch(true), launch(false)]);
try {
  await runLanes("3D", {
    "Landing: late, light and quiet when out of view": () => landing(gpu),
    "Map and menu: keyboard, and never more than two at once": () => map(gpu),
    "No graphics card: photographs": () => without(software, { check: photographsOnly("3d-none") }),
    "Graphics switched off: photographs": () =>
      without(gpu, { prepare: () => localStorage.setItem("corso_graphics_v1", "off"), check: photographsOnly("3d-off") }),
    "Reduced motion: one still frame, then nothing": () =>
      without(gpu, {
        options: { reducedMotion: "reduce" },
        check: async (page) => {
          await page.locator(".hero canvas").waitFor();
          await page.waitForTimeout(800);
          assert.equal(await framesIn(page, 1000), 0, "Nothing may keep moving");
          await shot(page, "3d-reduced-motion");
        },
      }),
  });
} finally {
  await Promise.all([gpu.close(), software.close()]);
}
