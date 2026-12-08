import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import crypto from "node:crypto";
import { getDb } from "./db";
import { sha256Hex, signSessionToken, verifySessionToken } from "./security";
import type { PublicUser, UserRole } from "./types";

export const SESSION_COOKIE_NAME = "corso_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function getClientIp(request?: Request | NextRequest): string {
  if (!request) return "127.0.0.1";
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0]?.trim() || "127.0.0.1";
  }
  return request.headers.get("x-real-ip") || "127.0.0.1";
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
    createdAt: String(row.created_at),
  };
}

export function recordAuditLog(params: {
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  status: "success" | "denied" | "error";
  detail?: string;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, ip_address, status, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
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

export function createSessionForUser(
  user: PublicUser,
  request?: Request | NextRequest
): { token: string; sessionId: string; expiresAt: string } {
  const db = getDb();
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

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, revoked_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
  ).run(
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

export function revokeSessionByToken(token: string): void {
  const payload = verifySessionToken(token);
  if (!payload) return;
  const db = getDb();
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`)
    .run(nowIso, payload.sid);

  if (process.env.VERCEL && res.changes === 0) {
    // Record revocation tombstone on this serverless instance even if created on another lambda
    try {
      db.prepare(
        `INSERT OR REPLACE INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, revoked_at, created_at)
         VALUES (?, ?, ?, 'revoked-sentinel', '127.0.0.1', ?, ?, ?)`
      ).run(
        payload.sid,
        payload.uid,
        sha256Hex(token),
        new Date(payload.exp).toISOString(),
        nowIso,
        nowIso
      );
    } catch {
      // Ignore FK violation if synthetic uid doesn't exist locally
    }
  }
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
  const verified = verifySessionToken(rawToken);
  if (!verified) return null;

  const db = getDb();
  let sess = db
    .prepare(
      `SELECT id, user_id, expires_at, revoked_at, token_hash FROM sessions WHERE id = ?`
    )
    .get(verified.sid);

  if (sess && sess.revoked_at !== null) return null;

  if (!sess && process.env.VERCEL) {
    // Cross-lambda stateless continuity on Vercel serverless using shared HMAC secret
    if (verified.exp <= Date.now()) return null;
    const ownerRow = db
      .prepare(`SELECT id FROM users WHERE id = ?`)
      .get(verified.uid);
    if (!ownerRow) return null;
    const expIso = new Date(verified.exp).toISOString();
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT OR IGNORE INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, 'vercel-lambda', '0.0.0.0', ?, NULL, ?)`
    ).run(verified.sid, verified.uid, sha256Hex(rawToken), expIso, nowIso);
    sess = {
      id: verified.sid,
      user_id: verified.uid,
      expires_at: expIso,
      revoked_at: null,
      token_hash: sha256Hex(rawToken),
    };
  }

  if (!sess || sess.revoked_at !== null) return null;
  if (Date.parse(String(sess.expires_at)) <= Date.now()) return null;
  if (String(sess.token_hash) !== sha256Hex(rawToken)) return null;

  const userRow = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(String(sess.user_id));
  if (!userRow) return null;

  return {
    user: mapUserRow(userRow),
    sessionId: String(sess.id),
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
    recordAuditLog({
      userId: ctx.user.id,
      action: "RBAC_ACCESS_DENIED",
      resourceType: "api",
      resourceId: new URL(request.url).pathname,
      ipAddress: ip,
      status: "denied",
      detail: `Role ${ctx.user.role} attempted restricted endpoint requiring [${allowedRoles.join(", ")}]`,
    });
    return {
      ok: false,
      response: Response.json(
        { error: "Insufficient permissions for this operation." },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user: ctx.user, sessionId: ctx.sessionId };
}
