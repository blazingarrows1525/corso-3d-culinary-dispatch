# ADR 001: Durable Storage with Neon Postgres & SQLite Test Driver

- **Status:** Accepted (Phase 2)
- **Files:** [`src/lib/db/client.ts`](../../src/lib/db/client.ts), [`src/lib/db/pg-config.ts`](../../src/lib/db/pg-config.ts), [`src/lib/db/types.ts`](../../src/lib/db/types.ts), [`src/lib/db/migrations/001_initial.sql`](../../src/lib/db/migrations/001_initial.sql), [`scripts/seed.ts`](../../scripts/seed.ts), [`src/instrumentation.ts`](../../src/instrumentation.ts)

## Context
The initial prototype persisted state to a local SQLite file under `os.tmpdir()`, re-seeding inside every cold `getDb()` call. On serverless runtimes (Vercel), ephemeral `/tmp` storage diverges across function instances and drops orders, chat threads, and revoked sessions across cold starts.

## Decision
1. **Production Driver (Neon Serverless Postgres via `pg` + `@vercel/functions`):**
   - `getDb()` selects PostgreSQL whenever `DATABASE_URL` or `POSTGRES_URL` is configured (unless `CORSO_DB_PATH=:memory:`), wrapping `pg.Pool` (`max: 10`, `idleTimeoutMillis: 15_000`) with `attachDatabasePool(pool)` so serverless lifecycles flush idle connections cleanly.
   - Schema changes live in [`src/lib/db/migrations/001_initial.sql`](../../src/lib/db/migrations/001_initial.sql) tracked via `_migrations`, executed cleanly by `npm run db:seed` (`scripts/seed.ts`) rather than on every hot request.
2. **Local Test Driver (`node:sqlite`):**
   - Behind the shared `DbClient` interface (`get`, `all`, `run`, `exec`, `transaction`), `SqliteDbClient` executes `?`-parameterized SQL against `:memory:` or local files while sequentializing concurrent transactions through a promise chain (`txChain`).
   - `translatePlaceholders` converts `?` parameters outside single-quoted string literals to Postgres `$1, $2, ...` parameters cleanly.
3. **TLS-Safe DNS Fallback (`buildPgConfig`):**
   - Outside Vercel (`!process.env.VERCEL`), `buildPgConfig` races OS DNS lookup at `450ms` (`resolveOsDnsFast`), falling back to `8.8.8.8` / `1.1.1.1` (`resolveViaPublicDns`) while preserving `ssl: { servername: originalHost, rejectUnauthorized: true }` so local/Windows dev environments never fail or downgrade certificate verification.
4. **Boot Warmup (`src/instrumentation.ts`):**
   - Next.js `register()` validates runtime secrets and warms the DB pool and read caches (`listRestaurants`, `listMenuItems`, `getMlGatesSnapshot`) bounded to `2500ms` so initial requests avoid cold TLS handshakes.

## Consequences
- Sessions, orders, evidence chains, rate-limit buckets, and chat history persist durably across restarts and horizontal instances.
- Unit tests (`npm test`) run hermetic and instant against `CORSO_DB_PATH=:memory:` with zero network dependency.
