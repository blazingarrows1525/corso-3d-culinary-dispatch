import { z } from "zod";
import { getDb } from "@/lib/db";
import {
  checkSharedRateLimit,
  createSessionForUser,
  getClientIp,
  mapUserRow,
  recordAuditLog,
  sessionCookieOptions,
} from "@/lib/auth";
import { verifyPassword } from "@/lib/security";
import { NextResponse } from "next/server";

const LoginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(6).max(128),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid email or password format", issues: parsed.error.issues },
      { status: 422 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const rlIp = await checkSharedRateLimit(`login-ip:${ip}`, 12, 5 * 60_000);
  const rlEmail = await checkSharedRateLimit(`login:${ip}:${email}`, 10, 5 * 60_000);
  const rl = !rlIp.allowed ? rlIp : rlEmail;
  if (!rl.allowed) {
    await recordAuditLog({
      action: "AUTH_LOGIN_RATE_LIMITED",
      resourceType: "auth",
      resourceId: email,
      ipAddress: ip,
      status: "denied",
      detail: `Rate limit exceeded on login for ${email}`,
    });
    return Response.json(
      { error: "Too many login attempts. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const db = await getDb();
  const row = await db.get(`SELECT * FROM users WHERE LOWER(email) = ?`, email);
  if (!row || !verifyPassword(parsed.data.password, String(row.password_hash))) {
    await recordAuditLog({
      userId: row ? String(row.id) : null,
      action: "AUTH_LOGIN_FAILED",
      resourceType: "auth",
      resourceId: email,
      ipAddress: ip,
      status: "denied",
      detail: "Invalid credentials supplied",
    });
    return Response.json({ error: "Invalid email or password" }, { status: 401 });
  }

  const user = mapUserRow(row);
  const { token, expiresAt } = await createSessionForUser(user, request);

  await recordAuditLog({
    userId: user.id,
    action: "AUTH_LOGIN_SUCCESS",
    resourceType: "auth",
    resourceId: user.id,
    ipAddress: ip,
    status: "success",
    detail: `Signed in as ${user.role}`,
  });

  const res = NextResponse.json({ user });
  const cookieOpts = sessionCookieOptions(expiresAt);
  res.cookies.set(cookieOpts.name, token, cookieOpts);
  return res;
}
