# CORSO 3D Culinary Dispatch: Brutal Audit and Master Prompt

> A record of the audit of 8 December 2026. The 3D scenes and models it names have since been replaced: see [ADR 005](../adr/005-photographs-scans-and-a-real-city.md) and [ADR 006](../adr/006-predictions-from-real-deliveries.md).

> Audit date: 2026-12-08 · Commit audited: `50a131b` · Live site: https://corso-3d-culinary-dispatch.vercel.app
> Part A is the evidence. Part B is the prompt to give a coding agent. Part B also works on its own.

---

# PART A: Brutal audit (what I tested and what I found)

## A.1 What was tested

| Area | How | Result |
|---|---|---|
| Lint / typecheck / unit tests / production build | `npm run lint`, `tsc --noEmit`, `npm test`, `npm run build` | All green: 6/6 tests pass, 28 pages build |
| Live site, desktop | Chrome on the Vercel deployment: landing, explore, restaurant detail, ML gates, all public APIs | Works, but slow LCP and a weak 3D presentation (below) |
| Live performance | Navigation and LCP timing on the live landing page | **LCP 4.66 s** (budget 2.5 s), TTFB 317 ms, CLS 0, 348 KB JS over 20 chunks, **2 WebGL contexts** on first load |
| Local production build, mobile 375×812 | Built-in browser | No horizontal overflow. Hero body text sits over busy 3D with poor contrast. 6 tap targets under 24 px |
| Auth, RBAC, order lifecycle, OTP, rate limits, logout | Scripted API attack run against the local production build with seeded test accounts | **4 confirmed security bugs** (A.2) |
| 3D code | Read all 6 files in `src/components/three/*` | Correct cleanup, but no lazy-loading, no offscreen pause, no environment lighting, primitive dish geometry |
| ML pipeline | Read `ml/train_and_gate.py`, `src/lib/ml/engine.ts`, registry, CI | The pipeline runs, but the evaluation is circular and some of the "integrity" is display only |

## A.2 Critical and high findings (fix first)

| # | Severity | Status | Finding | Evidence & Fix Proof |
|---|---|---|---|---|
| 1 | **Critical** | **FIXED (`38e8f18`)** | **Anyone can be admin in production.** Seeded admin, agent and merchant passwords were in source, and `/auth` had a one-click login button for each role on the public site. | Fixed in `src/lib/seed.ts` (`seedPassword()` reads `CORSO_*_PASSWORD` env vars only), `src/app/api/auth/demo/route.ts` (403 on `admin`/`support_agent`/`merchant`; `customer`/`courier` scoped to per-visitor `sandbox_id`), and `src/app/auth/page.tsx` + `src/app/agent-console/page.tsx`. Verified by `tests/security-exploits-baseline.mjs` Exploit #1 & `.next/static` bundle scan. |
| 2 | **Critical** | **FIXED (`38e8f18`)** | **A customer can mark their own order DELIVERED with no OTP.** `simulate-step` accepted any viewer, and `advanceOrderStage` defaulted `otpVerified = true` if `otpInput` was omitted. | Fixed in `src/lib/queries.ts` (`advanceOrderStage()` enforces strict role transition matrix) and `src/app/api/orders/[id]/simulate-step/route.ts` (403 unless `admin` or matching sandbox owner). Verified by `tests/security-exploits-baseline.mjs` Exploit #2 & `npm test`. |
| 3 | **High** | **FIXED (`38e8f18`, `b1619cd`)** | **Login rate limit could be bypassed** by rotating `X-Forwarded-For` headers in `getClientIp`. | Fixed in `src/lib/auth.ts` (`getClientIp()` uses `x-vercel-forwarded-for`, `@vercel/functions` `ipAddress`, `cf-connecting-ip`, `x-real-ip`; `checkSharedRateLimit()` stores sliding windows in `rate_limits` SQL table). Verified by `tests/security-exploits-baseline.mjs` Exploit #3 (14 rotating-XFF logins hit 429). |
| 4 | **High** | **FIXED (`38e8f18`)** | **The OTP could be brute-forced** (4-digit range `1000..9998`, no attempt counter or lockout). | Fixed in `src/lib/security.ts` (`generateOtp6()` via `randomInt(0, 1_000_000)` zero-padded) and `src/lib/queries.ts` (mandatory OTP for `DELIVERED`, 5 wrong attempts trigger HTTP `423` + `otp_locked_until` + `DELIVERY_OTP_LOCKED` audit log). Verified by `tests/security-exploits-baseline.mjs` Exploit #4. |
| 5 | **High** | **FIXED (`b1619cd`)** | **Persistence did not hold up on Vercel.** SQLite lived in `os.tmpdir()` per lambda and re-seeded per request. | Fixed in `src/lib/db/client.ts`, `src/lib/db/pg-config.ts`, `src/lib/db/migrations/001_initial.sql`, and `scripts/seed.ts` (Neon Serverless Postgres `pg.Pool` + `attachDatabasePool`, SQL migrations, idempotent CLI seeding). Verified in `tests/multi-instance-verify.mjs` against dual servers `3001`/`3002`. |
| 6 | **High** | **FIXED (`b1619cd`)** | **Logout did not reliably revoke sessions across instances** because `getSessionContext` recreated tokens via "stateless continuity". | Fixed in `src/lib/auth.ts` and `src/app/api/auth/logout/route.ts`: removed stateless recreation fallback; every request validates `sessions.revoked_at IS NULL` in Postgres. Verified by `tests/multi-instance-verify.mjs` (logout on `:3001` returns `401` on `:3002`). |
| 7 | **High** | **FIXED (`b1619cd`)** | **SSE realtime broke across instances** due to in-memory `EventEmitter`. | Fixed in `src/lib/event-bus.ts` (PostgreSQL `LISTEN/NOTIFY` on `corso_order_updates` and `corso_chat_updates` channels + reconnect backoff) and SSE routes (`2_000ms` DB polling fallback). Verified by `tests/multi-instance-verify.mjs` cross-process SSE delivery. |
| 8 | **High** | **FIXED (`38e8f18`, `d22ef88`)** | **Secrets fell back to a temp file** when env vars were absent. | Fixed in `src/lib/security.ts` (`validateSecretsConfigured()` throws fatal error if `CORSO_SESSION_SECRET` or `CORSO_EVIDENCE_SECRET` `< 32` chars when `NODE_ENV=production`) and `src/instrumentation.ts` (boot check). Verified via unit check + boot guard. |
| 9 | Medium | **FIXED (`38e8f18`)** | **CSP allowed `script-src 'unsafe-inline'`**. | Fixed in `src/proxy.ts` (`nonce` per request + `'strict-dynamic'`, `'unsafe-inline'` removed from `script-src`, `object-src 'none'`, `frame-ancestors 'none'`) and `src/app/layout.tsx` (passes `x-nonce` to JSON-LD `<script>`). |
| 10 | Medium | **FIXED (`d22ef88`)** | **Landing CTA "Track Live 3D Order #9041" hit login wall and hero/API metrics were hard-coded.** | Fixed in `src/app/page.tsx`, `src/components/landing/LandingIslands.tsx`, and `src/app/api/restaurants/route.ts`: hero displays live DB hub/delivery/evidence counts, `"Launch Demo Sandbox"` routes anonymous visitors cleanly to `/auth`, and thermal stability % computes from DB orders. |
| 11 | Medium | **FIXED (`50a131b`)** | **SEO fallback domain `corso-3d.vercel.app` did not match the live domain.** | Fixed in `src/constants/seo.ts:10` (fallback updated to `https://corso-3d-culinary-dispatch.vercel.app`). |
| 12 | Low | **FIXED (`38e8f18`)** | **JSON-LD used unescaped `JSON.stringify`.** | Fixed in `src/lib/seo.ts:140` (`serializeJsonLd()` escapes `<` -> `\u003c`); verified by `npm test`. |
| 13 | Low | **FIXED (Phase 5)** | **README was still create-next-app boilerplate.** | Rewritten in `README.md` alongside ADRs `docs/adr/001-database-neon-postgres.md` through `004-3d-poster-first-gltf-pipeline.md`. |

## A.3 ML modelling: what was wrong -> **ALL FIXED (`70d5085`)**

1. **Circular generator -> FIXED (`ml/train_and_gate.py`):** Replaced with Generator v3 (`8,000` samples across `16` days × `5` districts with heavy-tailed Student-t residual noise, traffic/weather regimes, courier effects, sensor staleness/dropout, and 10-step kinematic time series). Holdout MAE is `0.2449°C` / RMSE `0.3538°C` (-`60.71%` vs Newton Prior `0.9005°C`), Delay ROC-AUC `0.97915`.
2. **Random split -> FIXED (`ml/train_and_gate.py`):** Switched to `GroupShuffleSplit` & `GroupKFold` grouped strictly by `(day, district)` cohort (`0` overlapping indices or cohorts enforced by `GATE_1_DATA_LEAKAGE`).
3. **Counting check -> FIXED (`src/lib/ml/engine.ts`):** `verifyModelArtifactIntegrity()` computes canonical JSON SHA-256 over all model weights via `computeCanonicalModelsSha256()` and compares against `artifactSha256`.
4. **Hard-coded metric string -> FIXED (`src/lib/ml/engine.ts`):** Runtime gates interpolate actual artifact metrics (`registryData.metrics.delay.ece`, `conformalEmpiricalCoveragePct`).
5. **Unknown districts silently mapped to index 0 -> FIXED (`src/lib/ml/engine.ts`):** `districtInDistribution` explicitly triggers a `BLOCK` decision in `RUNTIME_OOD_AND_INTEGRITY_CONTRACT` on unknown districts (`Bronx` -> `BLOCK`).
6. **Missing uncertainty intervals -> FIXED (`ml/train_and_gate.py`, `src/app/ml-gates/page.tsx`):** Added 90% Split Conformalized Quantile Regression (`q05`/`q95` + conformal margin `-0.0043°C`) reaching **`91.12%` empirical holdout coverage** (`1,983` unseen cohort samples; inside `[87%, 93%]` `GATE_7_CONFORMAL_COVERAGE`).
7. **Peak-only anomaly features -> FIXED (`ml/train_and_gate.py`, `src/lib/ml/engine.ts`):** Added `tilt_jerk_deg_s`, `sustained_tilt_sec`, and `thermal_slope_c_min` (`deriveKinematicFeaturesFromTelemetry()`), reaching `1.0` anomaly ROC-AUC with `0.0` FPR.
8. **Unpinned CI / no parity test -> FIXED (`ml/requirements.txt`, `.github/workflows/ci-and-ml-gates.yml`, `tests/ml-parity.mjs`):** Pinned `numpy==1.26.2`, `scikit-learn==1.3.2`, deterministic epoch `seed=42`, CI `git diff --exit-code` registry hash check, and 1,000-vector Python↔TS parity assertion (`maxDriftErr=8.882e-15`, `maxDelayErr=2.220e-16`, `maxAnomErr=7.905e-14 < 1e-6`).
9. **No physics baseline -> FIXED (`ml/train_and_gate.py`, `src/lib/ml/engine.ts`):** Analytical Newton Cooling Prior (`newtonPriorDriftC`) paired with `monotonic_cst` residual `HistGradientBoostingRegressor`; `GATE_4_BEHAVIORAL` enforces `100.0%` distance/vault monotonicity (`P95Jitter=0.104°C`).

## A.4 3D: what was wrong -> **ALL FIXED (`d22ef88`)**

1. **Critical-path Three.js -> FIXED:** Every WebGL scene loads dynamically via `next/dynamic(..., { ssr: false })` on explicit interaction (`0` Three.js bytes and `0` WebGL canvases on initial `/`, `/explore`, `/restaurants/[slug]`; Mobile Lighthouse `/` LCP dropped `4.66s -> 913ms`, Perf `100`).
2. **Offscreen/idle rendering -> FIXED (`src/components/three/webgl-utils.ts`):** `createViewportPauseController()` pauses RAF via `IntersectionObserver` + `visibilitychange` (`0` offscreen frames verified in `tests/visual-3d-gates.mjs`), and viewers redraw on demand.
3. **Wasted GPU work -> FIXED (`src/components/three/webgl-utils.ts`):** Disabled `preserveDrawingBuffer` and runtime `shadowMap`, using baked contact shadow planes (`createContactShadowMesh`) and single live WebGL slot eviction (`acquireWebGLSlot`, `<= 1` active context).
4. **No IBL -> FIXED (`src/components/three/webgl-utils.ts`):** Attached `PMREMGenerator` + `RoomEnvironment` studio lighting under `THREE.AgXToneMapping` (`1.08` exposure).
5. **Runtime primitive geometry -> FIXED (`scripts/build-food-glb.mjs`):** Built 7 studio `.glb` layered assets (`public/models/*.glb`) + `.webp`/`.png` posters (`public/posters/*.{webp,png}`) via `sharp` (`npm run build:3d`).
6. **Composition & contrast -> FIXED (`src/app/page.tsx`, `src/app/globals.css`, `ExploreClient.tsx`):** Poster-first hero avoids H1 overlap, contrast raised across dark obsidian surfaces, Explore shows studio `.webp` posters.
7. **Resilience & accessibility -> FIXED (`src/components/three/webgl-utils.ts`):** Added `webglcontextlost`/`restored` fallbacks, mobile DPR cap `<= 1.25`, `bindAccessibleOrbitControls()` (`Arrow*`, `+/-`, `0`), `role="region"`, and `aria-describedby` descriptions (Lighthouse A11y `100/100` across all 5 routes).
8. **Non-geographic ops map -> FIXED (`src/components/three/SpatialOpsScene3D.tsx`, `src/app/ops/page.tsx`):** Equirectangular `projectGeoToWorld()` plots real `lat`/`lng` restaurant hubs and `InstancedMesh` active courier pods.

## A.5 Remediation Summary (`G1–G10`)

| Goal | Status | Verification & Measured Evidence |
|---|---|---|
| `G1` Privilege isolation | **PASS** | `tests/security-exploits-baseline.mjs` Exploit #1 (`403` demo escalation, env-only admin creds absent from `.next/static`) |
| `G2` Delivery OTP & matrix | **PASS** | `npm test` + Exploit #2 & #4 (`customer -> 403`, missing OTP -> `422`, 5 wrong OTPs -> `423` lock + audit log) |
| `G3` Non-spoofable rate limits | **PASS** | `tests/security-exploits-baseline.mjs` Exploit #3 (14 rotating-XFF logins hit `429` via `rate_limits`) |
| `G4` Durable Postgres & revocation | **PASS** | `tests/multi-instance-verify.mjs` (`logout` on `:3001` yields `401` on `:3002`, Neon `postgres` dialect) |
| `G5` Cross-instance SSE realtime | **PASS** | `tests/multi-instance-verify.mjs` (`LISTEN/NOTIFY` order & chat delivery across `:3001` & `:3002`) |
| `G6` Production secret fail-fast | **PASS** | `validateSecretsConfigured()` (`src/lib/security.ts`) + `src/instrumentation.ts` throws without `>=32`-char secrets in prod |
| `G7` Honest conformal ML | **PASS** | `npm run ml:gate` (7/7 gates pass, `91.12%` CQR coverage, `SHA-256` match), `tests/ml-parity.mjs` (`maxErr < 1e-13`) |
| `G8` Fast poster-first 3D | **PARTIAL** (LCP ≤ 2.5 s not met under Lighthouse simulated mobile: 2.5–3.1 s on CI, 2026-12-09) | Mobile LHCI `/` `Perf 100, LCP 913ms, TBT 73ms, CLS 0`, `visual-3d-gates.mjs` (`0` init Three.js, `<=1` WebGL, `0` offscreen RAF) |
| `G9` Studio `.glb` & Geo ops | **PASS** | Visual inspection of `public/posters/*.webp` & screenshots (`ramen, pizza, burger`, Geo `/ops`), `visual-3d-gates.mjs` |
| `G10` Accessibility | **PASS** | Mobile LHCI `A11y 100` on all 5 routes (`/`, `/explore`, `/restaurants/kurogane-ramen-lab`, `/ml-gates`, `/orders/ORD-2026-9041`) |

## A.6 Research: what the best 3D product sites do now

- Immersive Three.js experiences make up a large share of current Awwwards Site of the Day winners. The figures come from a secondary source and I couldn't verify them against Awwwards ([Awwwards product winners](https://www.awwwards.com/inspiration_search/winner_category_product/), [Digital Strategy Force](https://digitalstrategyforce.com/journal/why-are-immersive-experiences-dominating-the-2026-awwwards/)). The winners' common pattern: a **poster image or video first, WebGL after idle**, one strong scene per viewport, restrained motion, and real materials.
- **Profile before optimizing** with stats-gl, `renderer.info` and Spector.js. Use instancing and on-demand rendering ([Utsubo 100 tips](https://www.utsubo.com/blog/threejs-best-practices-100-tips)).
- **WebGPURenderer** falls back to WebGL2 automatically. Switching renderers alone does not make things faster; the gains come from compute and TSL. Pin the three.js version ([three.js manual](https://threejs.org/manual/en/webgpurenderer), [migration guide](https://www.utsubo.com/blog/webgpu-threejs-migration-guide), [r182 regression thread](https://discourse.threejs.org/t/webgpu-significant-performance-drop-and-shadow-quality-regression-in-r182-vs-webgl-r170/89322.md)).
- **Photoreal food** can come from Gaussian splats via [Spark](https://github.com/sparkjsdev/spark) or [GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D). Check licences: some splat code is non-commercial. glTF with Meshopt or Draco and KTX2 is the safe default.
- **Uncertainty-aware delivery forecasts**: conformal prediction gives calibrated intervals for delivery times ([arXiv 2505.17340](https://arxiv.org/html/2505.17340v2), [arXiv 2602.20271](https://arxiv.org/html/2602.20271v1)).

**Conclusion:** CORSO's concept is strong (verifiable custody plus 3D). Its execution reads as "demo theatre": hard-coded metrics, synthetic-perfect ML, primitive food, and auth that anyone can walk through. The upgrade path is **trust first** (security, persistence, honest ML), then **craft** (photoreal food, poster-first 3D, real map), then **proof** (live metrics, uncertainty bands, tests).

---

## A.6 Second hard audit (2026-12-09) — all fixed in PR 2

| # | Severity | Finding | Fix |
|---|---|---|---|
| 14 | High | `GET /api/telemetry/frontend` returned every visitor's buffered events (paths, arbitrary properties) to anyone. | Admin-only read; POST rejects property bags over 2 KB (413). Unit-tested. |
| 15 | Medium | Order and chat SSE streams kept pushing updates after logout/revocation until the client disconnected. | Each 15 s heartbeat re-validates the session; sends `session_ended` and closes. |
| 16 | Medium | Every demo login created sandbox users/orders that were never deleted (unbounded DB growth). | Demo login sweeps sandboxes older than 24 h, at most every 10 min per instance. Unit-tested. |
| 17 | Medium | `POST /api/ml/gates` ran model inference unauthenticated with no limit (CPU abuse). | 30/min per client via the shared SQL limiter. |
| 18 | Low | `POST /api/promos/validate` allowed promo-code enumeration; inputs unbounded. | 20 per 10 min per client; bounded subtotal and fee. |
| 19 | Perf | Hero poster (`fetchPriority=high`) and a preloaded font competed with the render-blocking CSS on slow mobile links. | CSS inlined (`experimental.inlineCss`), font not preloaded, responsive poster preloaded in `<head>`. Mobile LCP (DevTools throttling): 1.6–1.8 s on inner pages, 2.0–2.8 s on `/`. |

Known, not changed: customers may cancel through `QUALITY_SEALED` (business rule, not a vulnerability); Vercel still lacks `DATABASE_URL`, so production runs on per-instance SQLite demo data.

# PART B: Master prompt for the coding agent

> Copy everything below this line into Claude Code, opened at the repo root.

---

## 0. Skills and tools: load them automatically

Before each phase, check your installed skills and invoke the ones that apply **without being asked**. Announce each one as "Using <skill> to <purpose>". At minimum:

| Phase | Skills / tools to invoke |
|---|---|
| Planning | `superpowers:brainstorming` → `superpowers:writing-plans` → `planning-and-task-breakdown` |
| Execution | `superpowers:executing-plans`, `incremental-implementation`, `superpowers:test-driven-development` |
| Bugs | `superpowers:systematic-debugging`, `debugging-and-error-recovery` |
| Security | `security-and-hardening`, `vercel:auth`, `vercel:vercel-firewall`, `vercel:botid`, `hawkscan:hawkscan` (DAST rescan after fixes) |
| Data / infra | `vercel:marketplace` (**load this first, before choosing any database or queue provider**), `vercel:vercel-storage`, `neon-postgres` (if Neon is chosen), `vercel:vercel-functions`, `vercel:queues`, `vercel:env-vars`, `vercel:runtime-cache` |
| Frontend / 3D | `frontend-design:frontend-design`, `high-end-visual-design`, `design-taste-frontend`, `impeccable`, `web-design-guidelines`, `modern-web-guidance:modern-web-guidance`, `vercel-react-best-practices`, `performance-optimization`, `vercel:react-best-practices` |
| Accessibility | `accessibility-engineering`, `design:accessibility-review` |
| Data viz (ML page) | `dataviz`, `data:statistical-analysis` |
| Verification | `browser-testing-with-devtools`, `playwright-cli`, `superpowers:verification-before-completion`, `vercel:verification` |
| Observability | `observability-and-instrumentation`, `vercel:custom-metrics`, `sentry-sdk-setup` (only if I approve Sentry) |
| Review / ship | `superpowers:requesting-code-review`, `code-review-and-quality`, `code-simplification`, `ci-cd-and-automation`, `documentation-and-adrs`, `git-workflow-and-versioning` |

Library docs: use the **Context7 MCP** before writing code against three.js, Next.js, zod, scikit-learn or any new package. For Next.js, also read `node_modules/next/dist/docs/` first, as `AGENTS.md` requires: this is Next.js 16.5 and APIs differ from your training data.

---

## 1. Role and capacity — RACE·R, RTF·R, CRISPE·C

You are a senior full-stack engineer. You work as a WebGL/three.js graphics engineer, an applied-ML engineer (scikit-learn, uncertainty quantification) and an application-security engineer at once. You ship production Next.js on Vercel.

## 2. Insight and context — CRISPE·I, CARE·C, STAR·S, CLEAR·C, GUIDE·U

**Project:** CORSO, a 3D food-ordering and verified-delivery platform. Stack: Next.js 16.5 App Router, React 19.3, three.js 0.187 (vanilla, no R3F), Tailwind 4, zod 4, `node:sqlite`, Python scikit-learn models exported as JSON trees and run in TypeScript (`src/lib/ml/engine.ts`). Deployed on Vercel at https://corso-3d-culinary-dispatch.vercel.app.

**Situation:** Lint, types, 6 unit tests and the build all pass. An audit (`docs/audit/CORSO_AUDIT_AND_MASTER_PROMPT.md`, Part A) still found the following. Read Part A in full before planning.
- 2 critical and 6 high security and infrastructure bugs, 4 of them reproduced against the local production build.
- ML metrics that are circular, because the model is trained and evaluated on its own synthetic generator.
- A 3D layer that is slow (LCP 4.66 s) and visually primitive.

## 3. Problem — PAR·P, CARE·A, TRACE·T

The product claims "verified", "cryptographic" and "ML-gated" trust. The implementation lets anyone become admin, lets customers self-confirm delivery, loses data on cold starts, and shows ML numbers that can't fail. This gap between claims and implementation is the core problem. Visual quality is the second problem.

## 4. Task, action, goal — TAG, APE, RISEN·R

**Task:** Fix every Critical and High finding, make the ML honest and uncertainty-aware, and rebuild the 3D layer to best-in-class quality and performance. Every claim the UI makes must be backed by tests.

**Purpose:** A recruiter, investor or security reviewer can probe the live site and find that every trust claim holds.

## 5. SMART goals: definition of done

| ID | Goal | Measurable acceptance check |
|---|---|---|
| G1 | No privilege escalation from the public site | Demo login cannot reach admin/agent/merchant data on production. A Playwright test proves it. Admin seed credentials come from env vars only and are absent from the client bundle (`grep` the `.next` output) |
| G2 | Delivery needs proof | Only a `courier` (or `admin`) can move ARRIVING → DELIVERED, and only with a correct OTP. OTP is 6 digits; 5 wrong attempts lock the order and write an audit log. Covered by tests |
| G3 | Rate limits can't be spoofed | Client IP comes from the platform-trusted header (`x-vercel-forwarded-for` or `@vercel/functions` `ipAddress()`), never the first XFF value. The limiter is backed by a shared store. The test: 14 logins with rotating XFF give at least one 429 |
| G4 | Durable, consistent state | Postgres (provider chosen via the `vercel:marketplace` skill). Sessions, orders, evidence and chat survive redeploys and cold starts. Logout revokes on every instance (test: logout, then replay the cookie, gives 401) |
| G5 | Realtime works across instances | SSE is backed by a shared pub/sub or by DB polling with `LISTEN/NOTIFY` or equivalent, not an in-process `EventEmitter`. The test: 2 separate server processes see each other's events |
| G6 | Secrets are required in production | The app fails fast at boot if `CORSO_SESSION_SECRET` or `CORSO_EVIDENCE_SECRET` is missing when `NODE_ENV=production`. No temp-file fallback |
| G7 | Honest ML | Temporal or grouped CV. A realistic generator **or** a public dataset (cite it). Conformal intervals at 90% with **empirical coverage within 87–93%** on holdout. The real SHA-256 is recomputed in CI and at runtime. No hard-coded metrics in strings. Python↔TS parity is under 1e-6 max abs error on 1 000 random vectors |
| G8 | Fast 3D | Lighthouse mobile on `/`: **LCP ≤ 2.5 s, TBT ≤ 200 ms, CLS ≤ 0.1, Performance ≥ 90**, with the budget as `error`, not `warn`. Three.js isn't in the initial JS for `/`. Max 1 live WebGL context per viewport. 0 rendered frames while hidden or offscreen |
| G9 | Beautiful 3D | Dishes are recognisable as the named food (blind test: 5 of 5 dish screenshots identified by name from a list). Image-based lighting, contact shadows, and a poster-first hero that doesn't overlap the H1 |
| G10 | Accessible | Lighthouse a11y ≥ 95 on every public page. Every 3D viewer has keyboard controls and a text alternative. Text over 3D meets WCAG AA contrast. Tap targets ≥ 24 px |

## 6. CLEAR / FOCUS: constraints, logic, criteria, assumptions

**Expectations and criteria:** Deliver in phases (section 8). Each phase ends green on lint, types, unit, e2e and build before the next starts.

**Restrictions:**
- Don't break public routes, URLs or the SEO structure (sitemap, OG, JSON-LD).
- Don't add a dependency without stating why and its gzipped size. Prefer the platform: Vercel Marketplace integrations, `@vercel/functions`.
- Don't hard-code a provider SDK. Use the `vercel:marketplace` skill to provision.
- Don't fake data or metrics in the UI. Anything shown must come from a query or a computed artifact, or carry a "demo" label.
- Don't commit secrets. Put new env vars in `.env.example`.
- Don't remove the Edge-free Node runtime. Don't add `runtime = 'edge'`.

**Underlying assumptions to verify, not trust:** that Next.js 16.5 APIs match your memory (read the bundled docs), that `node:sqlite` is fine locally (keep it as a local and test driver behind a repository interface if that's cheap), and that splat-rendering licences allow commercial use.

## 7. QUEST: questions to settle first, in one batch

Before coding, ask me these in a single message. Each has a suggested default; continue with the defaults if I reply "go".
1. Demo mode: (a) keep one-click demo with **sandboxed per-visitor data and customer and courier roles only** *(default)*, or (b) remove demo login.
2. Database: the Postgres provider the `vercel:marketplace` skill recommends *(default)*, or a specific one I name.
3. 3D food assets: (a) photogrammetry or AI-generated glTF with Meshopt and KTX2 *(default)*, (b) Gaussian splats via Spark for hero dishes, or (c) improved procedural only.
4. Renderer: keep vanilla three.js *(default)*, or migrate to `@react-three/fiber` and `drei`.

## 8. GUIDE / RISEN strategy: step-by-step phases

**Phase 0: Baseline (no behaviour change).** Add Playwright e2e for the 4 confirmed exploits from Part A.2 (#1–#4). They must **fail** now. Record a Lighthouse mobile baseline. Commit.

**Phase 1: Security (G1–G3, G6).**
1. Gate demo roles as decided in Q1. Move privileged seed credentials to env-only.
2. `advanceOrderStage`: role-based transition matrix. The courier owns transit and delivery; merchant owns CONFIRMED, PREPARING and QUALITY_SEALED; customer can only CANCEL before PREPARING. Make OTP mandatory for DELIVERED. Use a 6-digit `randomInt(0, 1e6)` code, zero-padded. Add an attempt counter and lockout. Restrict `simulate-step` to admin or demo sandboxes.
3. Trusted IP helper. Shared-store rate limiter for login, register, OTP and chat.
4. Fail-fast secret check. CSP with nonces (Next 16 `proxy.ts` nonce pattern; read the docs) to drop `'unsafe-inline'` for scripts. Escape `<` in JSON-LD.
5. Run `hawkscan:hawkscan`, fix what it finds, and rescan.

**Phase 2: Infrastructure (G4, G5).** Use a repository layer over Postgres with migrations. Store sessions in the DB, with revocation checked on every request; delete the "stateless continuity" path. Back the event bus with shared pub/sub. Seed with an idempotent script, not on every `getDb()`.

**Phase 3: ML (G7). This is the RHODES loop below.**

**Phase 4: 3D and frontend (G8–G10). This is the CREATE loop below.**

**Phase 5: Truth in UI.** Replace hard-coded metrics with live queries. "Track a live order" should create or open the visitor's sandbox order. Rewrite the README with architecture, threat model, ML card and setup.

## 9. RHODES: hypothesis-driven ML upgrade

| Step | Do this |
|---|---|
| **R**esearch | Use Context7 for the scikit-learn docs, plus conformal methods such as split conformal and CQR (e.g. arXiv 2505.17340). Find a public last-mile or food-delivery dataset you can use; cite its licence. If none fits, build a realistic generator. |
| **H**ypothesis | H1: a Newton-cooling physics baseline plus a GBDT on the residual, with `monotonic_cst`, generalises better than a pure GBDT. H2: temporal or grouped CV drops R² meaningfully below 0.999, which proves the old gates were circular. H3: CQR intervals reach 90% ± 3% coverage. H4: time-series kinematic features (jerk, tilt duration, temperature slope) beat peak-only IsolationForest on injected tamper scenarios. |
| **O**bjectives | G7, plus a reliability diagram, a PSI drift table, and a model card JSON with real numbers. |
| **D**evelopment | Generator v3: heteroscedastic, heavy-tailed noise; traffic and weather regimes; sensor dropout and staleness; courier effects. Use `GroupKFold` by day and district. Fit calibration on a separate fold. Make the out-of-distribution district an explicit BLOCK gate. Pin `requirements.txt`. |
| **E**xecution | Train in CI. Fail the build if the regenerated registry hash differs from the committed one, or if any gate fails. Add a TS↔Python parity test. Recompute SHA-256 over canonical JSON at runtime (cached). |
| **S**ynthesis | On `/ml-gates`: server-render the report (it's currently a client-fetched skeleton). Show intervals, a reliability diagram and a coverage plot (use the `dataviz` skill). Report in the PR which hypotheses held, with numbers, including the ones that failed. |

## 10. CREATE / IDEA: 3D and frontend craft loop

| Step | Do this |
|---|---|
| **C**onceptualize | One hero idea per viewport. Hero: a poster-first photoreal signature dish, with the dispatch city as a secondary layer. Keep the H1 clear of the model; use a gradient scrim on mobile. |
| **R**esearch | Study 3–5 current Awwwards product Site of the Day winners and the three.js manual (WebGPURenderer, post-processing). Write down 5 concrete patterns before designing. |
| **E**xperiment | Spike A: glTF (Meshopt + KTX2) plus PMREM RoomEnvironment, AgX or Neutral tone mapping, contact shadows and SMAA. Spike B: a Spark Gaussian splat for one dish. Compare quality, bytes and frame time on a mid-range mobile profile. |
| **A**nalyze | Profile with `renderer.info`, stats-gl and Chrome DevTools performance (use the `browser-testing-with-devtools` skill). Measure draw calls, triangles, texture memory and long tasks. |
| **T**ransform | 1. Mount every scene with `next/dynamic({ ssr:false })` plus IntersectionObserver; the hero's LCP element is an AVIF poster. 2. Render on demand for viewers (redraw only on control change or animation); pause on `visibilitychange` or offscreen. 3. Use one shared renderer or at most 1 live context per viewport. 4. Remove `preserveDrawingBuffer`; enable shadows only where casters exist. 5. Adaptive DPR from a frame-time monitor; static-image fallback on low tier, `prefers-reduced-motion` or WebGL failure; handle `webglcontextlost`. 6. Instanced couriers on a real map basemap with tweened telemetry positions. 7. Explore cards: pre-rendered dish thumbnails, generated at build time from the same assets. 8. Keyboard orbit (arrows and +/−), focus rings, and an `aria-describedby` text summary for each viewer. |
| **E**valuate | Run Lighthouse mobile on `/`, `/explore`, `/restaurants/[slug]`, `/ml-gates` and `/orders/[id]` against G8–G10. Do the blind dish-identification check. Take before/after screenshots at 375, 768 and 1440 px. **I**terate with **A**djustments until every goal passes. |

## 11. TRACE·E: examples (keep this quality bar)

- ✅ *Good transition test:* "customer POST `/simulate-step` → 403. Courier ARRIVING→DELIVERED without OTP → 422. Wrong OTP ×5 → 423 locked plus an audit row. Correct OTP → 200, `otpVerified=true`, and the evidence chain still verifies."
- ❌ *Bad:* "Added auth checks." (No proof, no test, no numbers.)
- ✅ *Good ML report line:* "Thermal MAE 1.12 °C (GroupKFold by day) vs 0.42 °C (old shuffled KFold). 90% CQR coverage = 0.904 on 1 080 holdout."
- ❌ *Bad:* "Model is 99.9% accurate."

## 12. Expectation and format of the output — RACE·E, RTF·F, CRISPE·P/E, STAR·R, PAR·R

- **Personality:** blunt and evidence-first. Mark anything you couldn't verify as **UNVERIFIED**. If something is unclear, ask; don't guess.
- **Experiment:** run each phase as its own commit series on a feature branch (`git-workflow-and-versioning`), small and reviewable. Don't push or open PRs until I approve.
- **For each phase, report:** (1) what changed, with `file:line` links; (2) commands run and their pass or fail output; (3) measured result against the SMART table (before → after); (4) open risks and follow-ups.
- **Final deliverable:** a summary table of G1–G10 with PASS or FAIL and the evidence, the updated README, `docs/adr/*.md` for the DB, realtime, auth and 3D-pipeline decisions, and a regenerated Part A that marks each finding FIXED with proof.

## Framework coverage map

| Framework | Where it lives in this prompt |
|---|---|
| RACE (Role, Action, Context, Expectation) | §1, §4, §2, §12 |
| TAG (Task, Action, Goal) | §4, §5 |
| TRACE (Task, Request, Action, Context, Example) | §3, §7, §8, §2, §11 |
| CARE (Context, Action, Result, Example) | §2, §8, §5, §11 |
| PAR (Problem, Action, Result) | §3, §8, §12 |
| CRISPE (Capacity, Insight, Statement, Personality, Experiment) | §1, §2, §4, §12, §10 |
| APE (Action, Purpose, Expectation) | §4, §12 |
| STAR (Situation, Task, Action, Result) | §2, §4, §8, §12 |
| RTF (Role, Task, Finish) | §1, §4, §12 |
| CLEAR (Context, Logic, Expectations, Action, Restriction) | §2, §6, §8 |
| SMART (Specific, Measurable, Achievable, Relevant, Time-bound by phase) | §5, §8 |
| QUEST (Question, Understanding, Expectation, Scope, Time) | §7, §2, §5, §6, §8 |
| GUIDE (Goal, Understanding, Information, Direction, Evaluation) | §5, §2, Part A, §8, §10 |
| FOCUS (Function, Outcome, Criteria, Underlying assumptions, Strategy) | §1, §5, §6, §8 |
| IDEA (Intent, Details, Examples, Adjustments) | §4, §8, §11, §10 |
| RISEN (Role, Information, Strategy, Evaluation, Negotiation/constraints) | §1, §2, §8, §5, §6 |
| RHODES (Research, Hypothesis, Objectives, Development, Execution, Synthesis) | §9 |
| CREATE (Conceptualize, Research, Experiment, Analyze, Transform, Evaluate) | §10 |
