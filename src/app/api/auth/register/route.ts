import crypto from "node:crypto";
import { z } from "zod";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  checkSharedRateLimit,
  createSessionForUser,
  getClientIp,
  mapUserRow,
  recordAuditLog,
  sessionCookieOptions,
} from "@/lib/auth";
import { hashPassword, sanitizeText } from "@/lib/security";

const RegisterSchema = z.object({
  email: z.string().email().max(160),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
  name: z.string().min(2).max(80),
  phone: z.string().min(7).max(30).optional(),
  defaultAddress: z.string().min(5).max(200).optional(),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = await checkSharedRateLimit(`register:${ip}`, 8, 10 * 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "Too many new accounts from your network. Try again in ten minutes." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Fill in your name, a valid email and a password of at least 8 characters.", issues: parsed.error.issues },
      { status: 422 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const db = await getDb();
  const existing = await db.get(`SELECT id FROM users WHERE LOWER(email) = ?`, email);
  if (existing) {
    return Response.json(
      { error: "There is already an account with this email. Sign in instead." },
      { status: 409 }
    );
  }

  const userId = `usr-${crypto.randomUUID().slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const safeName = sanitizeText(parsed.data.name, 80);
  const safePhone = sanitizeText(parsed.data.phone || "+1 (212) 555-0199", 30);
  const safeAddress = sanitizeText(
    parsed.data.defaultAddress || "350 Hudson St, Suite 4B, Manhattan",
    200
  );

  // Security: Always assign least-privilege 'customer' role regardless of client payload
  await db.run(
    `INSERT INTO users (
      id, email, name, phone, role, password_hash, avatar_color,
      default_address, default_lat, default_lng, created_at
    ) VALUES (?, ?, ?, ?, 'customer', ?, '#ff6b2c', ?, 40.7282, -74.0076, ?)`,
    userId,
    email,
    safeName,
    safePhone,
    hashPassword(parsed.data.password),
    safeAddress,
    nowIso
  );

  // Create welcome AI Concierge thread for the new customer
  const welcomeThreadId = `thr-ai-${crypto.randomUUID().slice(0, 8)}`;
  await db.run(
    `INSERT INTO chat_threads (
      id, customer_id, order_id, channel, status, priority,
      assigned_agent_id, subject, handoff_summary, created_at, updated_at
    ) VALUES (?, ?, NULL, 'ai', 'active', 'normal', NULL, 'CORSO AI Culinary & Dispatch Concierge', NULL, ?, ?)`,
    welcomeThreadId,
    userId,
    nowIso,
    nowIso
  );
  await db.run(
    `INSERT INTO chat_messages (
      id, thread_id, sender_type, sender_id, sender_name, content,
      attachments_json, is_internal_note, created_at
    ) VALUES (?, ?, 'ai', NULL, 'CORSO AI Concierge', ?, '[]', 0, ?)`,
    `msg-${crypto.randomUUID().slice(0, 8)}`,
    welcomeThreadId,
    `Welcome to CORSO, ${safeName}! Ask me for 3D dish recommendations, macro/allergen specs, active promo codes (\`CORSO3D\`), or tap **Escalate to Human** anytime.`,
    nowIso
  );

  const row = (await db.get(`SELECT * FROM users WHERE id = ?`, userId))!;
  const user = mapUserRow(row);
  const { token, expiresAt } = await createSessionForUser(user, request);

  await recordAuditLog({
    userId: user.id,
    action: "AUTH_REGISTER_SUCCESS",
    resourceType: "auth",
    resourceId: user.id,
    ipAddress: ip,
    status: "success",
    detail: `Opened a customer account for ${email}`,
  });

  const res = NextResponse.json({ user }, { status: 201 });
  const cookieOpts = sessionCookieOptions(expiresAt);
  res.cookies.set(cookieOpts.name, token, cookieOpts);
  return res;
}
