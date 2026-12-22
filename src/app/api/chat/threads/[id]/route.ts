import crypto from "node:crypto";
import { z } from "zod";
import { getClientIp, recordAuditLog, requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { emitChatUpdate } from "@/lib/event-bus";
import { appendChatMessage, getChatThreadById } from "@/lib/queries";
import { sanitizeText } from "@/lib/security";

const PatchThreadSchema = z.object({
  action: z.enum([
    "escalate_to_human",
    "claim",
    "resolve",
    "reopen",
    "set_priority",
    "demo_agent_ping",
  ]),
  priority: z.enum(["normal", "high", "urgent"]).optional(),
  orderId: z.string().max(64).nullable().optional(),
  reason: z.string().max(400).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const { thread, forbidden } = await getChatThreadById(id, auth.user);
  if (forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!thread) {
    return Response.json({ error: "Thread not found" }, { status: 404 });
  }
  return Response.json({ thread });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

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
  const parsed = PatchThreadSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid action" }, { status: 422 });
  }

  const db = await getDb();
  const nowIso = new Date().toISOString();
  const isStaff = auth.user.role === "support_agent" || auth.user.role === "admin";
  const ip = getClientIp(request);

  if (parsed.data.action === "escalate_to_human") {
    const recentMsgs = (check.thread.messages || [])
      .slice(-4)
      .map((m) => `${m.senderName}: ${m.content.slice(0, 110)}`)
      .join(" | ");

    const orderId = parsed.data.orderId ?? check.thread.orderId;
    const summary = `AI->Human Handoff (${sanitizeText(parsed.data.reason || "Customer requested human specialist", 180)}). Context: ${recentMsgs}`;

    // Create a dedicated Human Support thread linked to same customer & order
    const humanThreadId = `thr-human-${crypto.randomUUID().slice(0, 8)}`;
    await db.run(
      `INSERT INTO chat_threads (
        id, customer_id, order_id, channel, status, priority,
        assigned_agent_id, subject, handoff_summary, created_at, updated_at
      ) VALUES (?, ?, ?, 'human', 'queued_human', 'high', NULL, ?, ?, ?, ?)`,
      humanThreadId,
      check.thread.customerId,
      orderId,
      orderId ? `About ${orderId}` : "A question for our team",
      summary,
      nowIso,
      nowIso
    );

    await appendChatMessage({
      threadId: humanThreadId,
      senderType: "system",
      senderId: null,
      senderName: "CORSO",
      content: "Passed on from the assistant. Someone from our team will join you here.",
      attachments: orderId
        ? [
            {
              type: "evidence_snapshot",
              title: `Latest reading, ${orderId}`,
              subtitle: "Attached for our team",
              data: { orderId },
            },
          ]
        : [],
    });

    await recordAuditLog({
      userId: auth.user.id,
      action: "CHAT_ESCALATED_TO_HUMAN",
      resourceType: "chat_thread",
      resourceId: humanThreadId,
      ipAddress: ip,
      status: "success",
      detail: `Escalated AI thread ${id} -> Human queue ${humanThreadId}`,
    });

    const created = (await getChatThreadById(humanThreadId, auth.user)).thread!;
    await emitChatUpdate(humanThreadId, created);
    return Response.json({ thread: created, escalatedThreadId: humanThreadId }, { status: 201 });
  }

  if (parsed.data.action === "demo_agent_ping") {
    if (check.thread.channel !== "human") {
      return Response.json({ error: "Demo human reply is only for human channel threads" }, { status: 422 });
    }
    const agentRow = await db.get(
      `SELECT id, name FROM users WHERE role = 'support_agent' LIMIT 1`
    );
    const agentId = agentRow ? String(agentRow.id) : "usr-agent-1";
    const agentName = agentRow ? String(agentRow.name) : "Elena Rostova";

    await db.run(
      `UPDATE chat_threads SET status = 'assigned_human', assigned_agent_id = ?, updated_at = ? WHERE id = ?`,
      agentId,
      nowIso,
      id
    );

    const lastCustomerMsg = [...(check.thread.messages || [])]
      .reverse()
      .find((m) => m.senderType === "customer");

    await appendChatMessage({
      threadId: id,
      senderType: "human_agent",
      senderId: agentId,
      senderName: agentName,
      content: `Hi ${check.thread.customerName || "there"}, thanks for writing. ${lastCustomerMsg ? `You said "${lastCustomerMsg.content.slice(0, 70)}". ` : ""}I am looking at ${check.thread.orderId ? "your order" : "this"} now and have asked the rider to put you first.`,
      attachments: check.thread.orderId
        ? [
            {
              type: "evidence_snapshot",
              title: `Latest reading, ${check.thread.orderId}`,
              subtitle: "Checked by our team",
              data: { orderId: check.thread.orderId },
            },
          ]
        : [],
    });

    const updated = (await getChatThreadById(id, auth.user)).thread!;
    await emitChatUpdate(id, updated);
    return Response.json({ thread: updated });
  }

  // Staff-only actions
  if (!isStaff) {
    return Response.json(
      { error: "Only support agents or admins can perform ticket management actions." },
      { status: 403 }
    );
  }

  if (parsed.data.action === "claim") {
    await db.run(
      `UPDATE chat_threads SET status = 'assigned_human', assigned_agent_id = ?, updated_at = ? WHERE id = ?`,
      auth.user.id,
      nowIso,
      id
    );
    await appendChatMessage({
      threadId: id,
      senderType: "system",
      senderId: null,
      senderName: "CORSO",
      content: `${auth.user.name} joined the conversation.`,
    });
  } else if (parsed.data.action === "resolve") {
    await db.run(
      `UPDATE chat_threads SET status = 'resolved', updated_at = ? WHERE id = ?`,
      nowIso,
      id
    );
    await appendChatMessage({
      threadId: id,
      senderType: "system",
      senderId: null,
      senderName: "CORSO",
      content: `${auth.user.name} marked this as solved.`,
    });
  } else if (parsed.data.action === "reopen") {
    await db.run(
      `UPDATE chat_threads SET status = 'assigned_human', updated_at = ? WHERE id = ?`,
      nowIso,
      id
    );
  } else if (parsed.data.action === "set_priority" && parsed.data.priority) {
    await db.run(
      `UPDATE chat_threads SET priority = ?, updated_at = ? WHERE id = ?`,
      parsed.data.priority,
      nowIso,
      id
    );
  }

  const updated = (await getChatThreadById(id, auth.user)).thread!;
  await emitChatUpdate(id, updated);
  return Response.json({ thread: updated });
}
