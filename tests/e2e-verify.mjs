/** Walks the site the way a customer, a rider and an intruder would. Start it through `npm run test:browser`. */
import assert from "node:assert/strict";
import { BASE_URL, assertFits, launch, openPage, runLanes, shot } from "./browser-kit.mjs";

const json = (method, body, cookie) => ({
  method,
  headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(body),
});
const api = (path, init) => fetch(`${BASE_URL}${path}`, init);
const cookiesOf = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

const RIDE = {
  targetTempC: 64, distanceKm: 2.8, courierSpeedKmh: 26, ambientTempC: 16, thermalVaultUpgrade: true,
  prepWaitMin: 6, maxTiltDeg: 1.4, gForcePeak: 1.05, district: "SoHo",
};

async function apiRules() {
  const health = await api("/api/health");
  assert.equal(health.status, 200);
  assert.match(health.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  assert.equal(health.headers.get("x-frame-options"), "DENY");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  const photo = await fetch(`${BASE_URL}/food/item-ramen-black-320.webp`);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("x-corso-security-gateway"), null, "Photos must not wake up the server");
  assert.match(photo.headers.get("cache-control"), /max-age=86400/);

  assert.equal((await api("/api/orders")).status, 401, "Orders need a sign-in");
  const login = await api("/api/auth/demo", json("POST", { role: "customer" }));
  assert.equal(login.status, 200);
  assert.ok(login.headers.getSetCookie().some((c) => c.includes("HttpOnly")), "Session cookie must be HttpOnly");
  const cookie = cookiesOf(login);
  assert.equal((await api("/api/ops/overview", { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await api("/api/orders/ORD-2026-9041", { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await api("/api/orders/ORD-2026-9041/transition", json("POST", { targetStage: "DELIVERED" }, cookie))).status, 403);

  const tries = [];
  for (let i = 0; i < 12 && tries.at(-1) !== 429; i += 1) {
    tries.push((await api("/api/auth/login", json("POST", { email: "bruteforce-target@corso.delivery", password: "WrongPassword123" }))).status);
  }
  assert.equal(tries.at(-1), 429, "Repeated wrong passwords must be stopped");

  const report = await (await api("/api/ml/gates")).json();
  assert.equal(report.gates.length, 7);
  assert.ok(report.gates.every((g) => g.passed), "Every model check must pass");
  assert.equal(report.runtimeIntegrityOk, true, "The shipped models must match their signatures");
  const decide = async (ride) => (await (await api("/api/ml/gates", json("POST", { ...RIDE, ...ride }))).json()).inference.overallGateDecision;
  assert.equal(await decide({}), "PASS");
  assert.equal(await decide({ district: "Bronx" }), "BLOCK", "No prediction for an area we do not serve");
  assert.equal(await decide({ maxTiltDeg: 18.5, gForcePeak: 2.85 }), "BLOCK", "A dropped box must be flagged");

  for (const path of ["/sitemap.xml", "/robots.txt", "/feed.xml", "/manifest.webmanifest", "/og.jpg", "/icon-512.png"]) {
    assert.equal((await api(path)).status, 200, path);
  }
  assert.equal((await api("/no-such-page")).status, 404);
  assert.doesNotMatch(await (await api("/restaurants/kurogane-ramen-lab")).text(), /aggregateRating/, "Sample reviews must not reach search engines as real ones");
}

/** Menu, dish, bag, checkout, delivery, review, then the help desk about that same order. */
async function customer(browser) {
  const { context, page, problems } = await openPage(browser);
  await page.goto(BASE_URL);
  await page.getByRole("heading", { level: 1, name: "Hot food that can prove it stayed hot." }).waitFor();
  await assertFits(page, "Landing");

  await page.goto(`${BASE_URL}/explore`);
  await page.getByRole("searchbox").fill("Black Garlic");
  await page.getByText("1 dish", { exact: false }).first().waitFor();
  await page.getByRole("button", { name: "Kurogane Black Garlic Tonkotsu", exact: true }).click();
  await page.getByRole("button", { name: "Heat", exact: true }).click();
  await page.waitForTimeout(1500);
  await shot(page, "dish-heat");
  await page.getByRole("button", { name: /^Add to bag/ }).click();
  await page.getByRole("dialog", { name: "Your bag" }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, "bag");

  await page.getByRole("link", { name: "Go to checkout" }).click();
  await page.waitForURL(/\/checkout/);
  const demo = page.getByRole("button", { name: "Use a demo account" });
  await demo.click();
  await demo.waitFor({ state: "detached" });
  await page.getByLabel("Promo code").fill("CORSO3D");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByText("Discount", { exact: true }).waitFor();
  await assertFits(page, "Checkout");
  await shot(page, "checkout");
  await page.getByRole("button", { name: "Place order" }).click();
  await page.waitForURL(/\/orders\/ORD-/);
  const orderPath = new URL(page.url()).pathname;

  const step = (label) => page.locator('[aria-current="step"]', { hasText: label }).waitFor();
  await step("Placed");
  await page.getByTestId("order-ml-summary").waitFor();
  const next = page.getByRole("button", { name: "Next step" });
  for (const label of ["Accepted", "Cooking", "Sealed", "Picked up", "On the way"]) {
    await next.click();
    await step(label);
  }
  await page.getByTestId("order-ml-summary").waitFor();
  await page.waitForTimeout(3500);
  await assertFits(page, "Tracker");
  await shot(page, "tracker-map");
  await page.getByRole("button", { name: "Ride along" }).click();
  await page.waitForTimeout(2500);
  await shot(page, "tracker-ride");
  await page.getByRole("button", { name: "Food", exact: true }).click();
  await page.waitForTimeout(1500);
  await shot(page, "tracker-food");
  for (const label of ["Arriving", "Delivered"]) {
    await next.click();
    await step(label);
  }
  await page.getByRole("button", { name: "Check the record" }).click();
  await page.getByText(/All 8 entries are intact/).waitFor();
  await page.getByRole("radio", { name: "4 out of 5" }).click();
  await page.getByLabel("Comment").fill("Still steaming");
  await page.getByRole("button", { name: "Send review" }).click();
  await page.getByText("Still steaming").waitFor();
  await shot(page, "tracker-delivered");

  await page.goto(`${BASE_URL}/orders`);
  await page.getByRole("link", { name: "See the record" }).first().waitFor();
  await page.waitForTimeout(600);
  await shot(page, "orders");

  await page.goto(`${BASE_URL}/support`);
  await page.getByRole("button", { name: "Where is my order?" }).click();
  await page.getByText(/°C/).first().waitFor();
  await page.getByRole("button", { name: "Get me a person" }).click();
  await page.getByText("Passed on from the assistant.", { exact: false }).waitFor();
  await page.getByLabel("Message", { exact: true }).fill("Can Marco leave it on the shelf?");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByText("Can Marco leave it on the shelf?").first().waitFor();
  await page.getByRole("button", { name: "Demo: make them reply" }).click();
  await page.getByText(/thanks for writing/).waitFor();
  await assertFits(page, "Help");
  await shot(page, "help-chat");

  await page.goto(`${BASE_URL}/security`);
  await page.getByRole("button", { name: "Sign out the others" }).waitFor();
  await assertFits(page, "Security");
  await shot(page, "security");

  // The same signed-in pages on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [orderPath, "/orders", "/support", "/security", "/checkout"]) {
    await page.goto(`${BASE_URL}${path}`);
    await page.waitForTimeout(900);
    await assertFits(page, `Phone ${path}`);
    await shot(page, `phone${path.startsWith("/orders/") ? "-tracker" : path.replace("/", "-")}`);
  }
  assert.deepEqual(problems, []);
  await context.close();
}

async function rider(browser) {
  const { context, page, problems } = await openPage(browser);
  await page.goto(`${BASE_URL}/auth`);
  assert.equal(await page.getByRole("button", { name: /admin|support agent|kitchen staff/i }).count(), 0, "No shortcut into staff accounts");
  await shot(page, "auth");
  await page.getByRole("button", { name: /As a rider/ }).click();
  await page.waitForURL(/\/ops/);
  const map = page.getByRole("region", { name: "3D operations map" });
  await map.waitFor();
  const summary = page.locator(`[id="${await map.getAttribute("aria-describedby")}"]`);
  assert.match(await summary.innerText(), /40\.7/, "The map needs a written description with real coordinates");
  await page.waitForTimeout(3500);
  await shot(page, "ops");
  await page.getByRole("button", { name: "Arriving" }).click();
  await page.getByLabel(/^Delivery code for/).fill("000000");
  await page.getByRole("button", { name: "Hand over" }).click();
  await page.getByRole("status").filter({ hasText: /code/i }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Hand over" }).count(), 1, "A wrong code must not complete the delivery");
  await assertFits(page, "Operations");

  await page.goto(`${BASE_URL}/agent-console`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  assert.equal(await page.getByRole("button", { name: /as (a |an )?(support|agent|admin)/i }).count(), 0, "No shortcut into the support desk");
  await shot(page, "support-desk");
  // The wrong code is refused with a 4xx, which Chrome also logs.
  assert.deepEqual(problems.filter((p) => !/status of 4\d\d/.test(p)), []);
  await context.close();
}

async function publicPages(browser) {
  const { context, page, problems } = await openPage(browser);
  await page.goto(`${BASE_URL}/ml-gates`);
  for (const id of ["KEPT_APART", "BEATS_SIMPLE", "HONEST_RANGE", "HONEST_ODDS", "SPOTS_LATE", "SENSIBLE", "EVERY_AREA"]) {
    await page.getByTestId(`gate-${id}`).waitFor();
  }
  await assertFits(page, "Predictions");
  for (const [example, decision] of [["Round the corner", "PASS"], ["Knocked over on the way", "BLOCK"], ["Somewhere we don\u2019t go", "BLOCK"]]) {
    await page.getByRole("button", { name: example }).click();
    await page.locator(`[data-testid="runtime-checks"][data-decision="${decision}"]`).waitFor();
  }
  await page.goto(`${BASE_URL}/credits`);
  await page.getByRole("heading", { level: 1, name: "Credits" }).waitFor();
  await assertFits(page, "Credits");
  await shot(page, "credits");

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/explore", "/restaurants/kurogane-ramen-lab", "/ml-gates", "/ops", "/orders", "/support", "/security", "/auth", "/checkout", "/credits", "/agent-console"]) {
    await page.goto(`${BASE_URL}${path}`);
    await page.waitForTimeout(700);
    await assertFits(page, `Phone ${path}`);
    await shot(page, `phone-public${path === "/" ? "-home" : path.replaceAll("/", "-")}`);
  }
  assert.deepEqual(problems, []);
  await context.close();
}

const browser = await launch();
try {
  await runLanes("Journeys", {
    "Rules of the API": apiRules,
    "A customer orders, follows, reviews and asks for help": () => customer(browser),
    "A rider delivers, and cannot cheat": () => rider(browser),
    "Pages anyone can open, on desktop and phone": () => publicPages(browser),
  });
} finally {
  await browser.close();
}
