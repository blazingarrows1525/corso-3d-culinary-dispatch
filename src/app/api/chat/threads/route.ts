import crypto from "node:crypto";
import { z } from "zod";
import { getClientIp, recordAuditLog, requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { emitChatUpdate } from "@/lib/event-bus";
import {
  appendChatMessage,
  getChatThreadById,
  listChatThreadsForViewer,
} from "@/lib/queries";
import { sanitizeText } from "@/lib/security";

const CreateThreadSchema = z.object({
  channel: z.enum(["ai", "human"]),
  subject: z.string().min(3).max(120),
  orderId: z.string().max(64).nullable().optional(),
  priority: z.enum(["normal", "high", "urgent"]).default("normal"),
  initialMessage: z.string().min(1).max(2000).optional(),
});

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const threads = await listChatThreadsForViewer(auth.user);
  return Response.json({ threads });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = CreateThreadSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", issues: parsed.error.issues }, { status: 422 });
  }

  const db = await getDb();
  let orderId: string | null = parsed.data.orderId || null;
  if (orderId) {
    const orderRow = await db.get(
      `SELECT id, customer_id FROM orders WHERE id = ?`,
      orderId
    );
    if (!orderRow) {
      orderId = null;
    } else if (
      auth.user.role === "customer" &&
      String(orderRow.customer_id) !== auth.user.id
    ) {
      return Response.json({ error: "Cannot attach another user's order" }, { status: 403 });
    }
  }

  const threadId = `thr-${parsed.data.channel}-${crypto.randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  const status = parsed.data.channel === "human" ? "queued_human" : "active";

  await db.run(
    `INSERT INTO chat_threads (
      id, customer_id, order_id, channel, status, priority,
      assigned_agent_id, subject, handoff_summary, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)`,
    threadId,
    auth.user.id,
    orderId,
    parsed.data.channel,
    status,
    parsed.data.priority,
    sanitizeText(parsed.data.subject, 120),
    nowIso,
    nowIso
  );

  if (parsed.data.channel === "human") {
    await appendChatMessage({
      threadId,
      senderType: "system",
      senderId: null,
      senderName: "CORSO Dispatch Desk",
      content:
        "Live Human Support ticket opened. Online specialists in the Agent Console can see your order telemetry and respond in real time.",
    });
  }

  if (parsed.data.initialMessage) {
    await appendChatMessage({
      threadId,
      senderType: "customer",
      senderId: auth.user.id,
      senderName: auth.user.name,
      content: sanitizeText(parsed.data.initialMessage, 2000),
    });
  }

  await recordAuditLog({
    userId: auth.user.id,
    action: "CHAT_THREAD_CREATED",
    resourceType: "chat_thread",
    resourceId: threadId,
    ipAddress: getClientIp(request),
    status: "success",
    detail: `Created ${parsed.data.channel} thread (${parsed.data.subject})`,
  });

  const { thread } = await getChatThreadById(threadId, auth.user);
  await emitChatUpdate(threadId, thread);
  return Response.json({ thread }, { status: 201 });
}
