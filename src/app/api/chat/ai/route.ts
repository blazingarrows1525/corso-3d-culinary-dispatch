import crypto from "node:crypto";
import { z } from "zod";
import { checkSharedRateLimit, requireAuth } from "@/lib/auth";
import { generateAiConciergeReply } from "@/lib/ai-concierge";
import { getDb } from "@/lib/db";
import { emitChatUpdate } from "@/lib/event-bus";
import { appendChatMessage, getChatThreadById } from "@/lib/queries";
import { sanitizeText } from "@/lib/security";

const AiChatSchema = z.object({
  threadId: z.string().max(64).optional(),
  orderId: z.string().max(64).nullable().optional(),
  message: z.string().min(1).max(2000),
});

export async function POST(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const rl = await checkSharedRateLimit(`ai-chat:${auth.user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "That was a lot of messages at once. Try again in a minute." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = AiChatSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Write a message first." }, { status: 422 });
  }

  const db = await getDb();
  let threadId = parsed.data.threadId;

  if (threadId) {
    const check = await getChatThreadById(threadId, auth.user);
    if (check.forbidden) {
      return Response.json({ error: "This conversation belongs to someone else." }, { status: 403 });
    }
    if (!check.thread || check.thread.channel !== "ai") {
      threadId = undefined;
    }
  }

  if (!threadId) {
    const existingAi = await db.get(
      `SELECT id FROM chat_threads WHERE customer_id = ? AND channel = 'ai' ORDER BY updated_at DESC LIMIT 1`,
      auth.user.id
    );
    if (existingAi) {
      threadId = String(existingAi.id);
    } else {
      threadId = `thr-ai-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      await db.run(
        `INSERT INTO chat_threads (
          id, customer_id, order_id, channel, status, priority,
          assigned_agent_id, subject, handoff_summary, created_at, updated_at
        ) VALUES (?, ?, ?, 'ai', 'active', 'normal', NULL, 'CORSO AI Culinary & Dispatch Concierge', NULL, ?, ?)`,
        threadId,
        auth.user.id,
        parsed.data.orderId || null,
        nowIso,
        nowIso
      );
    }
  }

  const cleanMsg = sanitizeText(parsed.data.message, 2000);
  const userMessage = await appendChatMessage({
    threadId,
    senderType: "customer",
    senderId: auth.user.id,
    senderName: auth.user.name,
    content: cleanMsg,
  });

  const reply = await generateAiConciergeReply(
    auth.user,
    cleanMsg,
    parsed.data.orderId
  );

  const aiMessage = await appendChatMessage({
    threadId,
    senderType: "ai",
    senderId: null,
    senderName: "CORSO assistant",
    content: reply.content,
    attachments: reply.attachments,
  });

  const { thread } = await getChatThreadById(threadId, auth.user);
  await emitChatUpdate(threadId, thread);

  return Response.json({
    thread,
    userMessage,
    aiMessage,
    suggestHumanHandoff: reply.suggestHumanHandoff,
  });
}
