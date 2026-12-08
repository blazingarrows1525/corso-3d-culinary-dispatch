# CORSO Hardening & Rebuild Implementation Plan

> Baseline audit: `docs/audit/CORSO_AUDIT_AND_MASTER_PROMPT.md`
> Branch: `fix/audit-hardening-and-rebuild`

**Goal:** Resolve all critical and high security/infrastructure findings (`G1–G6`), replace circular ML evaluation with realistic conformal uncertainty + physics priors (`G7`), rebuild 3D food and dispatch scenes for mobile `LCP <= 2.5s` (`G8–G10`), and eliminate hard-coded UI telemetry.

**Decisions Confirmed:**
1. Demo mode: Sandboxed per-visitor workspaces (`customer` and `courier` demo roles only); privileged credentials strictly env-only and excluded from client bundles.
2. Database & Pub/Sub: Neon Postgres repository + migrations (`pg` pooled connection via `@vercel/functions` `attachDatabasePool` + local SQLite test driver) with DB-backed sessions/revocation, DB-backed rate limits, and DB/Postgres `LISTEN/NOTIFY` multi-instance SSE fanout.
3. 3D Assets & Renderer: Compiled `.glb` food meshes + studio PMREM `RoomEnvironment` PBR + static studio poster renders generated at build time, driven by vanilla `three@0.187.0` with `next/dynamic({ ssr: false })` + `IntersectionObserver`.

## Phases
- **Phase 0 (Baseline — Recorded):**
  - `node tests/security-exploits-baseline.mjs` -> Exited `1` (`4 security exploit assertions failed`): Exploit #1 admin 1-click button on `/auth`, Exploit #2 customer `simulate-step` returned `200`, Exploit #3 rotating XFF headers bypassed rate limit without `429`, Exploit #4 OTP is 4 digits (`"6633"`) without lockout.
  - Mobile Lighthouse on `/` (localhost `next start`): Performance `0.69` (`TBT 2913 ms`, `LCP 949 ms`, `CLS 0`, `465 KB`), Accessibility `0.91` (`6` `color-contrast` violations), Best Practices `1.00`, SEO `1.00`.
- **Phase 1 (Security — G1, G2, G3, G6):** Remove client admin demo credentials/buttons; enforce role-specific `advanceOrderStage` state machine + 6-digit OTP + 5-attempt lockout (`423`); lock `simulate-step` to admin/demo sandbox; platform-trusted IP extraction (`x-vercel-forwarded-for`); fail-fast production secrets; `proxy.ts` CSP nonces + escaped JSON-LD. Verify exploit suite flips green.
- **Phase 2 (Infrastructure — G4, G5):** Repository abstraction over Neon Postgres + migrations + idempotent CLI seed (`scripts/seed.ts`); remove stateless session continuity; verify logout revocation across instances; shared rate-limiter & multi-process SSE verified across 2 independent Next server processes.
- **Phase 3 (ML RHODES Loop — G7):** Realistic telemetry generator v3, Newton-cooling prior + monotonic GBDT residual (`monotonic_cst`), `GroupKFold` by day/district, CQR 90% empirical coverage (`87-93%`), time-series kinematic features for IsolationForest, explicit OOD district block gate, runtime canonical SHA-256 verification, 1,000-vector Python-TS `< 1e-6` parity test, pinned `requirements.txt`, SSR `/ml-gates` page.
- **Phase 4 (3D & Craft CREATE Loop — G8, G9, G10):** Poster-first hero + lazy `IntersectionObserver` dynamic 3D mounts, `.glb` dish assets + IBL + contact shadows, adaptive DPR, offscreen pause, `webglcontextlost`, keyboard orbit + screen reader summaries, geographic lat/lng Ops map, pre-rendered Explore dish posters, Lighthouse mobile `>= 90` perf & `>= 95` a11y.
- **Phase 5 (UI Truth, Docs, ADRs):** Replace hard-coded hero metrics & `#9041` CTA with live DB aggregates + visitor sandbox order creation; rewrite `README.md`, create `docs/adr/*.md`, update Part A findings with `FIXED` proofs & G1-G10 scorecard.
