# ADR 002: Cross-Instance Realtime via PostgreSQL LISTEN/NOTIFY + SSE Polling

- **Status:** Accepted (Phase 2)
- **Files:** [`src/lib/event-bus.ts`](../../src/lib/event-bus.ts), [`src/lib/ssr-cache.ts`](../../src/lib/ssr-cache.ts), [`src/app/api/orders/[id]/stream/route.ts`](../../src/app/api/orders/[id]/stream/route.ts), [`src/app/api/chat/threads/[id]/stream/route.ts`](../../src/app/api/chat/threads/[id]/stream/route.ts), [`tests/multi-instance-verify.mjs`](../../tests/multi-instance-verify.mjs)

## Context
Using an in-memory Node `EventEmitter` as a pub/sub bus fails on multi-instance or serverless deployments: a mutation handled by instance A (`POST /api/orders/[id]/transition` or `POST /api/chat/threads/[id]/messages`) never reaches an SSE subscriber connected to instance B.

## Decision
1. **Shared Postgres Pub/Sub (`LISTEN/NOTIFY`):**
   - `emitOrderUpdate` and `emitChatUpdate` emit PostgreSQL `NOTIFY` messages on channels `corso_order_updates` and `corso_chat_updates` (alongside local dispatch and `invalidateSsrCache` on order updates).
   - `ensureRealtimeListener()` maintains a dedicated non-pooled `pg.Client` (configured via `buildPgConfig` with auto-reconnect backoff) subscribed via `LISTEN`.
2. **2,000ms DB Poll Fallback + 15,000ms Heartbeat:**
   - Each SSE stream calls `ensureRealtimeListener()` on connect, listens for push notifications, polls the database every `2_000ms` as a resilience fallback (`pollFallback`), and emits SSE `ping` frames every `15_000ms`.
3. **Viewer-Scoped Authorization on Every Frame:**
   - Both SSE routes re-query `getOrderByIdForViewer(id, auth.user)` or `getChatThreadById(id, auth.user)` on notification before writing `event: order` / `event: thread`, ensuring internal support-agent notes never leak to customer streams.

## Consequences
- Verified across two independent Next.js server processes (`http://127.0.0.1:3001` and `http://127.0.0.1:3002`) in [`tests/multi-instance-verify.mjs`](../../tests/multi-instance-verify.mjs).
- Works without external Redis/queue dependencies on top of the provisioned Postgres instance.
