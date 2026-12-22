import { getSessionContext, requireAuth } from "@/lib/auth";
import { ensureRealtimeListener, subscribeOrderUpdate } from "@/lib/event-bus";
import { forecastOrder } from "@/lib/ml/snapshot";
import { getOrderByIdForViewer } from "@/lib/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const initial = await getOrderByIdForViewer(id, auth.user);
  if (initial.forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!initial.order) {
    return Response.json({ error: "Order not found" }, { status: 404 });
  }

  await ensureRealtimeListener().catch(() => {});

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let lastStamp = `${initial.order!.updatedAt}:${initial.order!.evidenceEvents.length}`;
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // stream already closed
        }
      };

      send("order", initial.order);

      const pushLatest = async () => {
        const latest = await getOrderByIdForViewer(id, auth.user).catch(() => ({
          order: null,
          forbidden: false,
        }));
        if (latest.order) {
          const nextStamp = `${latest.order.updatedAt}:${latest.order.evidenceEvents.length}`;
          if (nextStamp !== lastStamp) {
            lastStamp = nextStamp;
            send("order", latest.order);
            send("forecast", await forecastOrder(latest.order));
          }
        }
      };

      const unsubscribe = subscribeOrderUpdate(id, () => {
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
