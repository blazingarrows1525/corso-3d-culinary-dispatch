const LCP_BUDGET_MS = 2500;
const TBT_BUDGET_MS = 200;
const CLS_BUDGET = 0.1;

module.exports = {
  ci: {
    collect: {
      startServerCommand: "npm run start",
      startServerReadyPattern: "Ready in",
      url: [
        "http://127.0.0.1:3000/",
        "http://127.0.0.1:3000/explore",
        "http://127.0.0.1:3000/restaurants/kurogane-ramen-lab",
        "http://127.0.0.1:3000/ml-gates",
        "http://127.0.0.1:3000/orders/ORD-2026-9041",
      ],
      numberOfRuns: 3,
      settings: {
        formFactor: "mobile",
        // Applied (DevTools) throttling actually slows network and CPU during the run.
        // The default simulated model replays an unthrottled trace; against a fast local
        // CI server every script finishes before first paint, so it charged ~1 s of
        // hydration to LCP that real throttled loads do not show. Budgets are unchanged.
        throttlingMethod: "devtools",
        screenEmulation: {
          mobile: true,
          width: 412,
          height: 823,
          deviceScaleFactor: 2,
          disabled: false,
        },
        chromeFlags: "--no-sandbox --headless=new --enable-webgl",
      },
    },
    assert: {
      aggregationMethod: "median",
      assertions: {
        "categories:performance": ["error", { minScore: 0.9 }],
        "categories:accessibility": ["error", { minScore: 0.95 }],
        "categories:best-practices": ["error", { minScore: 0.9 }],
        "categories:seo": ["error", { minScore: 0.95 }],
        "largest-contentful-paint": ["error", { maxNumericValue: LCP_BUDGET_MS }],
        "total-blocking-time": ["error", { maxNumericValue: TBT_BUDGET_MS }],
        "cumulative-layout-shift": ["error", { maxNumericValue: CLS_BUDGET }],
      },
    },
    upload: {
      target: "filesystem",
      outputDir: ".lighthouseci",
    },
  },
};
