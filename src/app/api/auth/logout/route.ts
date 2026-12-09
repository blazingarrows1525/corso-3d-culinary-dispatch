import { NextRequest, NextResponse } from "next/server";
import {
  getClientIp,
  getSessionContext,
  recordAuditLog,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";

export async function POST(request: NextRequest) {
  const ctx = await getSessionContext(request);
  const rawToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    await revokeSessionByToken(rawToken);
  }
  if (ctx) {
    await recordAuditLog({
      userId: ctx.user.id,
      action: "AUTH_LOGOUT",
      resourceType: "auth",
      resourceId: ctx.sessionId,
      ipAddress: getClientIp(request),
      status: "success",
      detail: "User signed out and session revoked",
    });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
