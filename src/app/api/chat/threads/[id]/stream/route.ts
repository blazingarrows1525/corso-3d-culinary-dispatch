import { getSessionContext, requireAuth } from "@/lib/auth";
import { ensureRealtimeListener, subscribeChatUpdate } from "@/lib/event-bus";
import { getChatThreadById } from "@/lib/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const initial = await getChatThreadById(id, auth.user);
  if (initial.forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!initial.thread) {
    return Response.json({ error: "Thread not found" }, { status: 404 });
  }

  await ensureRealtimeListener().catch(() => {});

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let lastStamp = `${initial.thread!.updatedAt}:${initial.thread!.messages?.length ?? 0}`;
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // ignore closed stream
        }
      };

      send("thread", initial.thread);

      const pushLatest = async () => {
        // Re-query with viewer permissions so internal agent notes never leak to customer SSE!
        const latest = await getChatThreadById(id, auth.user).catch(() => ({
          thread: null,
          forbidden: false,
        }));
        if (latest.thread) {
          const nextStamp = `${latest.thread.updatedAt}:${latest.thread.messages?.length ?? 0}`;
          if (nextStamp !== lastStamp) {
            lastStamp = nextStamp;
            send("thread", latest.thread);
          }
        }
      };

      const unsubscribe = subscribeChatUpdate(id, () => {
        void pushLatest();
      });

      const pollFallback = setInterval(() => {
        void pushLatest();
      }, 2_000);

      // Every heartbeat re-validates the session, so a logout or revocation
      // ends the stream instead of leaking updates to a dead session.
      const heartbeat = setInterval(() => {
        void getSessionContext(request)
          .then((ctx) => {
            if (!ctx || ctx.sessionId !== auth.sessionId) {
              send("session_ended", { reason: "Session expired or revoked" });
              cleanup?.();
              try {
                controller.close();
              } catch {
                // already closed
              }
              return;
            }
            send("ping", { ts: Date.now() });
          })
          .catch(() => send("ping", { ts: Date.now() }));
      }, 15_000);

      cleanup = () => {
        clearInterval(pollFallback);
        clearInterval(heartbeat);
        unsubscribe();
      };

      request.signal.addEventListener("abort", () => {
        cleanup?.();
        try {
          controller.close();
        } catch {
          // ignore
        }
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
