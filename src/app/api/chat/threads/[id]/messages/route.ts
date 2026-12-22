import { z } from "zod";
import { checkSharedRateLimit, getClientIp, requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { emitChatUpdate } from "@/lib/event-bus";
import { appendChatMessage, getChatThreadById } from "@/lib/queries";
import { sanitizeText } from "@/lib/security";
import type { ChatAttachment } from "@/lib/types";

const AttachmentSchema = z.object({
  type: z.enum([
    "dish_card",
    "order_card",
    "evidence_snapshot",
    "promo_card",
    "handoff_action",
  ]),
  title: z.string().max(120),
  subtitle: z.string().max(180).optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});

const PostMessageSchema = z.object({
  content: z.string().min(1).max(2000),
  isInternalNote: z.boolean().default(false),
  attachments: z.array(AttachmentSchema).max(4).default([]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const rl = await checkSharedRateLimit(`chat-msg:${auth.user.id}`, 40, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "That was a lot of messages at once. Try again in a minute." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { id } = await context.params;
  const check = await getChatThreadById(id, auth.user);
  if (check.forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!check.thread) {
    return Response.json({ error: "Thread not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = PostMessageSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Write a message first." }, { status: 422 });
  }

  const isStaff = auth.user.role === "support_agent" || auth.user.role === "admin";
  if (parsed.data.isInternalNote && !isStaff) {
    return Response.json(
      { error: "Only support staff can write private notes." },
      { status: 403 }
    );
  }

  const db = await getDb();
  if (isStaff && check.thread.channel === "human" && !check.thread.assignedAgentId) {
    await db.run(
      `UPDATE chat_threads SET status = 'assigned_human', assigned_agent_id = ?, updated_at = ? WHERE id = ?`,
      auth.user.id,
      new Date().toISOString(),
      id
    );
  }

  const senderType = isStaff ? "human_agent" : "customer";
  const senderName = isStaff
    ? `${auth.user.name}${parsed.data.isInternalNote ? " (Internal)" : " (Support Desk)"}`
    : auth.user.name;

  const msg = await appendChatMessage({
    threadId: id,
    senderType,
    senderId: auth.user.id,
    senderName,
    content: sanitizeText(parsed.data.content, 2000),
    attachments: parsed.data.attachments as ChatAttachment[],
    isInternalNote: parsed.data.isInternalNote,
  });

  const updated = (await getChatThreadById(id, auth.user)).thread!;
  await emitChatUpdate(id, { message: msg, thread: updated, ip: getClientIp(request) });
  return Response.json({ message: msg, thread: updated }, { status: 201 });
}
