import { requireAuth } from "@/lib/auth";
import { subscribeOrderUpdate } from "@/lib/event-bus";
import { getOrderByIdForViewer } from "@/lib/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const initial = getOrderByIdForViewer(id, auth.user);
  if (initial.forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!initial.order) {
    return Response.json({ error: "Order not found" }, { status: 404 });
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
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

      const unsubscribe = subscribeOrderUpdate(id, () => {
        const latest = getOrderByIdForViewer(id, auth.user);
        if (latest.order) {
          send("order", latest.order);
        }
      });

      const heartbeat = setInterval(() => {
        send("ping", { ts: Date.now() });
      }, 15_000);

      cleanup = () => {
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
