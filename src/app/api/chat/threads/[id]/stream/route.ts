import { requireAuth } from "@/lib/auth";
import { subscribeChatUpdate } from "@/lib/event-bus";
import { getChatThreadById } from "@/lib/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const initial = getChatThreadById(id, auth.user);
  if (initial.forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!initial.thread) {
    return Response.json({ error: "Thread not found" }, { status: 404 });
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
          // ignore closed stream
        }
      };

      send("thread", initial.thread);

      const unsubscribe = subscribeChatUpdate(id, () => {
        // Re-query with viewer permissions so internal agent notes never leak to customer SSE!
        const latest = getChatThreadById(id, auth.user);
        if (latest.thread) {
          send("thread", latest.thread);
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
