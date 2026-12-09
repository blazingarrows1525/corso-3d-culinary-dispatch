import { z } from "zod";
import { getClientIp, requireAuth } from "@/lib/auth";
import { checkRateLimit } from "@/lib/security";

const TelemetryEventSchema = z.object({
  event: z.string().min(2).max(64),
  path: z.string().max(240).optional(),
  timestamp: z.string().max(64).optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
});

// Bounded in-memory ring buffer so serverless telemetry inspection works with zero DB lock overhead
const recentFrontendEvents: Array<{
  event: string;
  path: string;
  timestamp: string;
  properties: Record<string, unknown>;
}> = [];

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`telemetry:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return Response.json({ error: "Telemetry rate limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = TelemetryEventSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid telemetry event" }, { status: 422 });
  }
  // Keep buffered events small: drop oversized property bags instead of storing them.
  const props = parsed.data.properties || {};
  if (JSON.stringify(props).length > 2048) {
    return Response.json({ error: "Telemetry properties too large" }, { status: 413 });
  }

  recentFrontendEvents.unshift({
    event: parsed.data.event,
    path: parsed.data.path || "/",
    timestamp: parsed.data.timestamp || new Date().toISOString(),
    properties: props,
  });
  if (recentFrontendEvents.length > 50) {
    recentFrontendEvents.length = 50;
  }

  return Response.json({ ok: true, buffered: recentFrontendEvents.length }, { status: 202 });
}

export async function GET(request: Request) {
  // Buffered events come from every visitor: only admins may read them.
  const auth = await requireAuth(request, ["admin"]);
  if (!auth.ok) return auth.response;
  return Response.json({
    ok: true,
    bufferedCount: recentFrontendEvents.length,
    recentEvents: recentFrontendEvents.slice(0, 15),
  });
}
