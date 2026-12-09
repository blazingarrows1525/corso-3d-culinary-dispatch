# ADR 003: Auth Revocation, Demo Sandboxing, RBAC Matrix & Nonce CSP

- **Status:** Accepted (Phase 1 & Phase 2)
- **Files:** [`src/lib/security.ts`](../../src/lib/security.ts), [`src/lib/auth.ts`](../../src/lib/auth.ts), [`src/lib/seed.ts`](../../src/lib/seed.ts), [`src/lib/queries.ts`](../../src/lib/queries.ts), [`src/proxy.ts`](../../src/proxy.ts), [`src/lib/seo.ts`](../../src/lib/seo.ts), [`src/app/api/auth/demo/route.ts`](../../src/app/api/auth/demo/route.ts), [`src/app/api/orders/[id]/simulate-step/route.ts`](../../src/app/api/orders/[id]/simulate-step/route.ts)

## Context
The pre-audit codebase contained four exploitable flaws: public 1-click admin/agent/merchant logins, customer self-confirmation of `DELIVERED` without OTP, `X-Forwarded-For` header spoofing bypassing login rate limits, 4-digit OTP brute-forcing without lockout, `'unsafe-inline'` scripts in CSP, temp-file secret fallbacks, and stateless cookie revival after logout.

## Decision
1. **Fail-Fast Secrets & DB-Backed Session Revocation:**
   - `validateSecretsConfigured()` throws on startup/request whenever `NODE_ENV === "production"` (excluding Next build phase) without `CORSO_SESSION_SECRET` and `CORSO_EVIDENCE_SECRET` (`>= 32` chars). No temp-file fallback exists.
   - `getSessionContext()` verifies both the HMAC-SHA256 signature and the `sessions` database row (`revoked_at IS NULL`, `expires_at`, and matching `sha256Hex(rawToken)`), ensuring `POST /api/auth/logout` revokes tokens immediately across every server instance.
2. **Environment-Only Privileged Credentials & Isolated Visitor Sandboxes:**
   - `seedPassword()` in `src/lib/seed.ts` reads `CORSO_ADMIN_PASSWORD`, `CORSO_AGENT_PASSWORD`, `CORSO_MERCHANT_PASSWORD` from environment variables only (defaulting to random CSPRNG bytes if unset), leaving zero staff passwords in source or client bundles.
   - `POST /api/auth/demo` permits only `customer` and `courier` roles, provisioning isolated per-visitor/IP `sandbox_id` accounts (`is_sandbox = 1`) and isolated sample orders (`is_sandbox = 1`) so public visitors cannot inspect or mutate real orders.
3. **Platform-Trusted IP & Shared Sliding-Window Rate Limiter:**
   - `getClientIp()` prioritizes trusted platform headers (`x-vercel-forwarded-for`, `@vercel/functions` `ipAddress`, `cf-connecting-ip`, `x-real-ip`) and never trusts the spoofable first `X-Forwarded-For` element.
   - `checkSharedRateLimit()` persists atomic counters in the `rate_limits` table across login, registration, demo provisioning, OTP, and chat endpoints.
4. **Role Transition Matrix & 6-Digit OTP Lockout:**
   - `advanceOrderStage()` enforces strict forward stage ownership (`merchant`: `CONFIRMED -> PREPARING -> QUALITY_SEALED`; `courier`: `PICKED_UP -> IN_TRANSIT -> ARRIVING -> DELIVERED`; `customer`: cancel only prior to `PREPARING`).
   - `DELIVERED` requires a matching 6-digit `generateOtp6()` (`randomInt(0, 1_000_000)`) compared via `safeEqualString`; 5 wrong attempts lock the order (`423`, `otp_locked_until`, `DELIVERY_OTP_LOCKED` audit log). `/simulate-step` restricts simulation to `admin` or matching sandbox session owners.
5. **Nonce CSP & JSON-LD Escaping:**
   - `src/proxy.ts` issues a cryptographic per-request nonce (`script-src 'self' 'nonce-...' 'strict-dynamic'`, `frame-ancestors 'none'`, `object-src 'none'`).
   - `serializeJsonLd()` escapes `<` -> `\u003c` on structured data injection.

## Consequences
- Eliminates client-side staff backdoors, session resurrection, OTP brute force, and spoofed XFF bypasses, verified by `npm test`, `tests/e2e-verify.mjs`, `tests/multi-instance-verify.mjs`, and `tests/security-exploits-baseline.mjs`.
