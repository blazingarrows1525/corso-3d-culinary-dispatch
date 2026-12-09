# CORSO — 3D Culinary Dispatch & Verifiable Chain-of-Custody Platform

CORSO is a full-stack food delivery, live 3D inspection, and verifiable delivery platform built with Next.js 16.5 (App Router, React 19, TypeScript, Tailwind CSS v4), vanilla Three.js (`0.187`), Neon Serverless Postgres (`node:sqlite` for isolated unit tests), and a reproducible Python `scikit-learn` -> TypeScript inference pipeline.

---

## Architecture & Decision Records

| Area | Decision | ADR |
|---|---|---|
| Storage & Migrations | Neon Serverless Postgres (`pg` + `@vercel/functions`), `001_initial.sql`, TLS-safe DNS fallback, `:memory:` SQLite unit-test driver | [ADR 001](./docs/adr/001-database-neon-postgres.md) |
| Realtime Streaming | PostgreSQL `LISTEN/NOTIFY` cross-instance pub/sub + `2,000ms` DB polling fallback + viewer-scoped SSE | [ADR 002](./docs/adr/002-realtime-postgres-listen-notify.md) |
| Auth, RBAC & CSP | Env-only staff credentials, isolated demo sandboxes, DB session revocation, 6-digit OTP lockout, trusted IP limiter, nonce CSP | [ADR 003](./docs/adr/003-auth-sandbox-csp-security.md) |
| 3D Graphics & Perf | Build-time `.glb` + `.webp`/`.png` studio pipeline (`AgX` + PMREM `RoomEnvironment`), poster-first SSR, single WebGL slot eviction | [ADR 004](./docs/adr/004-3d-poster-first-gltf-pipeline.md) |

---

## Security Threat Model & Controls

- **Zero Public Staff Escalation (`G1`):** `seedPassword()` ([`src/lib/seed.ts`](./src/lib/seed.ts)) provisions `admin`, `support_agent`, and `merchant` passwords strictly from environment variables (`CORSO_ADMIN_PASSWORD`, `CORSO_AGENT_PASSWORD`, `CORSO_MERCHANT_PASSWORD`) or random CSPRNG bytes. Public `POST /api/auth/demo` only issues isolated `customer` / `courier` sandboxes (`is_sandbox = 1`) and returns `403` for privileged roles.
- **Role Transition Matrix & 6-Digit OTP Delivery Proof (`G2`):** `advanceOrderStage()` ([`src/lib/queries.ts`](./src/lib/queries.ts)) separates merchant (`CONFIRMED -> PREPARING -> QUALITY_SEALED`), courier (`PICKED_UP -> IN_TRANSIT -> ARRIVING -> DELIVERED`), and pre-prep customer cancel rights. Marking `DELIVERED` requires a matching 6-digit zero-padded OTP (`generateOtp6()`), locking the order (`423`, `DELIVERY_OTP_LOCKED` audit row) after 5 wrong attempts. `POST /api/orders/[id]/simulate-step` rejects non-admin real customers (`403`).
- **Anti-Spoof IP Extraction & Shared Rate Limiting (`G3`):** `getClientIp()` ([`src/lib/auth.ts`](./src/lib/auth.ts)) reads platform-trusted headers (`x-vercel-forwarded-for`, `@vercel/functions` `ipAddress`, `cf-connecting-ip`, `x-real-ip`) instead of client-supplied first `X-Forwarded-For` hops. Counters persist atomically in the `rate_limits` database table (`checkSharedRateLimit()`).
- **Immediate Logout Revocation & Fail-Fast Secrets (`G4`, `G6`):** `getSessionContext()` validates HMAC tokens against the `sessions` table (`revoked_at IS NULL`) on every request. `validateSecretsConfigured()` ([`src/lib/security.ts`](./src/lib/security.ts), called at server startup via [`src/instrumentation.ts`](./src/instrumentation.ts)) throws if `CORSO_SESSION_SECRET` or `CORSO_EVIDENCE_SECRET` (`>= 32` chars) is absent in production.
- **Strict Nonce CSP & Safe JSON-LD:** [`src/proxy.ts`](./src/proxy.ts) attaches a per-request cryptographic nonce (`script-src 'self' 'nonce-...' 'strict-dynamic'`, removing `'unsafe-inline'`). `serializeJsonLd()` ([`src/lib/seo.ts`](./src/lib/seo.ts)) escapes `<` as `\u003c`.

---

## Conformal ML Model Card (`corso-ml-v3.0.0-cqr`)

- **Training Pipeline:** [`ml/train_and_gate.py`](./ml/train_and_gate.py) (`numpy==1.26.2`, `scikit-learn==1.3.2`, deterministic `seed=42`)
- **Dataset & Splitting:** `8,000` synthetic realistic multi-regime deliveries across `16` days × `5` Manhattan districts (`Flatiron`, `SoHo`, `Tribeca`, `Chelsea`, `Greenwich`) with `GroupKFold` isolated by `(day, district)` cohort (`4,514` train / `1,503` conformal calibration / `1,983` unseen holdout cohorts). Includes heavy-tailed Student-t residual noise, weather/traffic regimes, sensor staleness, and 10-step kinematic time series (`tilt_jerk_deg_s`, `sustained_tilt_sec`, `thermal_slope_c_min`).
- **Models Exported to TypeScript ([`src/lib/ml/engine.ts`](./src/lib/ml/engine.ts)):**
  1. **Thermal Drift + 90% Split CQR:** Analytical Newton Cooling Prior (`newtonPriorDriftC`) + monotonic `HistGradientBoostingRegressor` (`monotonic_cst` on distance, speed, thermal vault, prep wait) + `q05`/`q95` conformalized quantile envelopes (`91.12%` empirical holdout coverage, `1.068°C` mean interval width).
  2. **Late-SLA Risk:** Out-of-group Platt Sigmoid calibrated `RandomForestClassifier` (`0.97915` holdout ROC-AUC vs `0.5056` dummy, `0.03258` ECE, `0.05807` Brier).
  3. **Kinematic Custody Guard:** `RobustScaler` + `IsolationForest` over shock & sustained-tilt features (`1.0` anomaly ROC-AUC, `0.0` false-positive rate).
- **Integrity & Parity:** Canonical JSON SHA-256 (`78fcbbb28864d776ea8e9b2089058ac996bdc9995d9439f3fbc11fcb1c3a7b10`) is verified at runtime and in CI (`git diff --exit-code src/lib/ml/model-registry.json`); [`tests/ml-parity.mjs`](./tests/ml-parity.mjs) asserts Python `scikit-learn` <-> TypeScript max absolute diff `< 1e-6` across `1,000` random vectors plus explicit out-of-distribution (`Bronx`) `BLOCK` behavior.

---

## 3D Studio Pipeline & Mobile Performance Benchmarks

Pre-built studio assets in [`public/models/`](./public/models/) and [`public/posters/`](./public/posters/) are generated via `npm run build:3d` ([`scripts/build-food-glb.mjs`](./scripts/build-food-glb.mjs)). WebGL scenes load lazily on interaction (`next/dynamic(..., { ssr: false })`), cap mobile pixel ratio at `<= 1.25`, pause on offscreen/hidden tabs (`IntersectionObserver` + `visibilitychange`), evict background WebGL contexts (`max 1` active slot), and expose keyboard orbit + `aria-describedby` summaries.

> **Update (2026-12-09, PR 2):** inlined CSS (`experimental.inlineCss`), a `<head>` preload for the responsive hero poster (640/960/1280 w), and removing the font preload brought mobile LCP under real DevTools throttling to **1.6–1.8 s** on `/explore`, `/ml-gates` and `/restaurants/[slug]`, and **2.0–2.8 s** on `/` (machine-load dependent). CI now runs Lighthouse with `throttlingMethod: "devtools"`; the 2.5 s LCP budget is unchanged.
>
> **Measurement note (2026-12-09):** the table below could not be reproduced with Lighthouse 12's default *simulated* mobile throttling. On GitHub CI and locally (SQLite, same `lighthouserc.cjs`), LCP measures **2.5–3.1 s** on every route, and the CI `largest-contentful-paint ≤ 2500 ms` assertion fails. This predates the Kitchen-to-Doorstep story: commit `d22ef88` measures 3.07–3.13 s vs 2.93–3.00 s on the current branch. FCP is ~0.94 s. The LCP gap is Lantern counting ~1 s of `react-dom`/hydration main-thread work that runs before the first paint. Treat the numbers below as the earlier claim, not current measurements.

Earlier reported Mobile Lighthouse CI scores (`lighthouserc.cjs`, Chrome throttled mobile emulation, 3 runs per URL, `"error"` assertions):

| Route | Perf | A11y | BP | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| `/` | 100 | 100 | 100 | 100 | 913 ms | 73 ms | 0 |
| `/explore` | 95 | 100 | 100 | 100 | 937 ms | 180 ms | 0 |
| `/restaurants/kurogane-ramen-lab` | 100 | 100 | 100 | 100 | 762 ms | 51 ms | 0 |
| `/ml-gates` | 93 | 100 | 100 | 100 | 935 ms | 175 ms | 0 |
| `/orders/ORD-2026-9041` | 100 | 100 | 100 | 100 | 761 ms | 78 ms | 0 |

---

## Setup & Verification Commands

1. **Configure Environment:** Copy `.env.example` to `.env.local` and set `CORSO_SESSION_SECRET`, `CORSO_EVIDENCE_SECRET` (`>= 32` chars), and `DATABASE_URL` (or omit `DATABASE_URL` to use local SQLite at `CORSO_DB_PATH`).
2. **Install & Seed:**
   ```bash
   npm ci
   python -m pip install -r ml/requirements.txt
   npm run db:seed
   ```
3. **Run All Verification Gates:**
   ```bash
   npm run ml:gate                         # Retrain & verify 7 conformal/group ML gates
   npx tsx tests/ml-parity.mjs             # 1,000-vector Python <-> TS parity (< 1e-6)
   npm run build:3d                        # Regenerate .glb dish assets & .webp/.png posters
   npm run lint && npx tsc --noEmit        # ESLint & strict TypeScript check
   npm test                                # Security, RBAC, OTP, Custody & AI unit tests
   npm run build                           # Production Next.js 16.5 Turbopack build
   npx -y @lhci/cli autorun                # Mobile Lighthouse CI across all 5 routes
   node tests/e2e-verify.mjs               # Full browser E2E, RBAC, 3D modes, dual chat
   node tests/visual-3d-gates.mjs          # Lazy 3D, single WebGL slot, 0 offscreen RAF, Geo ops
   node tests/security-exploits-baseline.mjs # Regression verification of A.2 exploits #1-#4
   node tests/multi-instance-verify.mjs    # Dual Next.js server logout revocation & LISTEN/NOTIFY SSE
   ```
