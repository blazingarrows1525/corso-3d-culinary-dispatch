import { ipAddress } from "@vercel/functions";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import crypto from "node:crypto";
import { getDb } from "./db";
import {
  sha256Hex,
  signSessionToken,
  validateSecretsConfigured,
  verifySessionToken,
} from "./security";
import type { PublicUser, UserRole } from "./types";

export const SESSION_COOKIE_NAME = "corso_session";
export const SANDBOX_COOKIE_NAME = "corso_sandbox_id";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function getClientIp(request?: Request | NextRequest): string {
  if (!request) return "127.0.0.1";
  const vercelIp = request.headers.get("x-vercel-forwarded-for");
  if (vercelIp) {
    return vercelIp.split(",")[0]?.trim() || "unknown";
  }
  if (process.env.VERCEL) {
    return ipAddress(request) || "unknown";
  }
  return request.headers.get("x-real-ip") || "local-loopback";
}

export function mapUserRow(row: Record<string, unknown>): PublicUser {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    phone: String(row.phone),
    role: String(row.role) as UserRole,
    avatarColor: String(row.avatar_color),
    defaultAddress: String(row.default_address),
    defaultLat: Number(row.default_lat),
    defaultLng: Number(row.default_lng),
    isSandbox: Boolean(row.is_sandbox),
    sandboxId: row.sandbox_id ? String(row.sandbox_id) : null,
    createdAt: String(row.created_at),
  };
}

export async function recordAuditLog(params: {
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  status: "success" | "denied" | "error";
  detail?: string;
}): Promise<void> {
  try {
    const db = await getDb();
    await db.run(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, ip_address, status, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `aud-${crypto.randomUUID()}`,
      params.userId ?? null,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      params.ipAddress ?? null,
      params.status,
      params.detail ?? null,
      new Date().toISOString()
    );
  } catch {
    // Non-fatal audit insert failure
  }
}

export async function createSessionForUser(
  user: PublicUser,
  request?: Request | NextRequest
): Promise<{ token: string; sessionId: string; expiresAt: string }> {
  const db = await getDb();
  const sessionId = `ses-${crypto.randomUUID()}`;
  const now = Date.now();
  const expMs = now + SESSION_TTL_MS;
  const expiresAt = new Date(expMs).toISOString();
  const token = signSessionToken({
    sid: sessionId,
    uid: user.id,
    role: user.role,
    exp: expMs,
  });

  await db.run(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, revoked_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    sessionId,
    user.id,
    sha256Hex(token),
    request?.headers.get("user-agent")?.slice(0, 200) ?? "browser",
    getClientIp(request),
    expiresAt,
    new Date(now).toISOString()
  );

  return { token, sessionId, expiresAt };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  const payload = verifySessionToken(token);
  if (!payload) return;
  const db = await getDb();
  await db.run(
    `UPDATE sessions SET revoked_at = ? WHERE id = ?`,
    new Date().toISOString(),
    payload.sid
  );
}

export async function getSessionContext(request?: NextRequest | Request): Promise<{
  user: PublicUser;
  sessionId: string;
} | null> {
  let rawToken: string | undefined;

  if (request && "cookies" in request && typeof request.cookies?.get === "function") {
    rawToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  } else if (request) {
    const cookieHeader = request.headers.get("cookie") || "";
    const match = cookieHeader
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${SESSION_COOKIE_NAME}=`));
    if (match) {
      rawToken = decodeURIComponent(match.slice(SESSION_COOKIE_NAME.length + 1));
    }
  } else {
    try {
      const store = await cookies();
      rawToken = store.get(SESSION_COOKIE_NAME)?.value;
    } catch {
      rawToken = undefined;
    }
  }

  if (!rawToken) return null;
  validateSecretsConfigured();
  const verified = verifySessionToken(rawToken);
  if (!verified) return null;

  const db = await getDb();
  const row = await db.get<Record<string, unknown>>(
    `SELECT
       s.id AS _sess_id,
       s.expires_at AS _sess_expires_at,
       s.revoked_at AS _sess_revoked_at,
       s.token_hash AS _sess_token_hash,
       u.*
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ?`,
    verified.sid
  );

  if (!row || row._sess_revoked_at !== null) return null;
  if (Date.parse(String(row._sess_expires_at)) <= Date.now()) return null;
  if (String(row._sess_token_hash) !== sha256Hex(rawToken)) return null;

  return {
    user: mapUserRow(row),
    sessionId: String(row._sess_id),
  };
}

export function sessionCookieOptions(expiresAt: string) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(expiresAt),
  };
}

export async function checkSharedRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  const db = await getDb();
  const now = Date.now();
  const nextReset = now + windowMs;
  const row = await db.get<{ count: number | string; reset_at: number | string }>(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ? THEN ? ELSE rate_limits.reset_at END
     RETURNING count, reset_at`,
    key,
    nextReset,
    now,
    now,
    nextReset
  );

  const countNum = Number(row?.count ?? 1);
  const resetAt = Number(row?.reset_at ?? nextReset);
  if (countNum > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, limit - countNum),
    retryAfterSec: 0,
  };
}

export async function requireAuth(
  request: NextRequest | Request,
  allowedRoles?: UserRole[]
): Promise<
  | { ok: true; user: PublicUser; sessionId: string }
  | { ok: false; response: Response }
> {
  const ctx = await getSessionContext(request);
  const ip = getClientIp(request);

  if (!ctx) {
    return {
      ok: false,
      response: Response.json(
        { error: "Authentication required. Please sign in." },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(ctx.user.role)) {
    await recordAuditLog({
      userId: ctx.user.id,
      action: "RBAC_FORBIDDEN",
      resourceType: "endpoint",
      resourceId: new URL(request.url).pathname,
      ipAddress: ip,
      status: "denied",
      detail: `Role '${ctx.user.role}' attempted restricted action.`,
    });
    return {
      ok: false,
      response: Response.json(
        {
          error: `Forbidden: requires role ${allowedRoles.join(" or ")}. Current role: ${ctx.user.role}.`,
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user: ctx.user, sessionId: ctx.sessionId };
}
