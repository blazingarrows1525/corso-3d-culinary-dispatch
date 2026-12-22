import { NextRequest } from "next/server";
import { getClientIp, recordAuditLog, requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  listAuditLogsForViewer,
  listChatThreadsForViewer,
  listOrdersForViewer,
} from "@/lib/queries";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const db = await getDb();
  const sessionRows = await db.all(
    `SELECT id, user_agent, ip_address, expires_at, revoked_at, created_at
     FROM sessions
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT 15`,
    auth.user.id
  );
  const sessions = sessionRows.map((s) => ({
    id: String(s.id),
    isCurrent: String(s.id) === auth.sessionId,
    userAgent: s.user_agent ? String(s.user_agent) : "unknown",
    ipAddress: s.ip_address ? String(s.ip_address) : "127.0.0.1",
    expiresAt: String(s.expires_at),
    revokedAt: s.revoked_at ? String(s.revoked_at) : null,
    createdAt: String(s.created_at),
  }));

  const auditLogs = await listAuditLogsForViewer(auth.user);

  // GDPR Data Subject Export
  if (request.nextUrl.searchParams.get("export") === "1") {
    const [orders, threads] = await Promise.all([
      listOrdersForViewer(auth.user),
      listChatThreadsForViewer(auth.user),
    ]);

    await recordAuditLog({
      userId: auth.user.id,
      action: "GDPR_DATA_EXPORTED",
      resourceType: "user",
      resourceId: auth.user.id,
      ipAddress: getClientIp(request),
      status: "success",
      detail: "Downloaded a copy of your data",
    });

    return new Response(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          subject: auth.user,
          sessions,
          orders,
          supportThreads: threads,
          auditLogs,
        },
        null,
        2
      ),
      {
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": `attachment; filename="corso-gdpr-export-${auth.user.id}.json"`,
        },
      }
    );
  }

  return Response.json({
    user: auth.user,
    sessions,
    auditLogs,
    securityControls: {
      passwordHashing: "scrypt (N=16384, r=8, p=1) + 128-bit per-user salt",
      sessionTransport: "HMAC-SHA256 signed HttpOnly SameSite=Lax + DB revocation",
      evidenceIntegrity: "HMAC-SHA256 sequential hash chain per order stage",
      paymentHygiene: "Luhn validated + tokenized last-4 only (no PAN/CVV stored)",
      headersActive: [
        "Content-Security-Policy",
        "X-Frame-Options: DENY",
        "X-Content-Type-Options: nosniff",
        "Referrer-Policy",
        "Permissions-Policy",
      ],
    },
  });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.run(
    `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL`,
    nowIso,
    auth.user.id,
    auth.sessionId
  );

  await recordAuditLog({
    userId: auth.user.id,
    action: "SESSIONS_REVOKED_OTHER",
    resourceType: "session",
    resourceId: auth.sessionId,
    ipAddress: getClientIp(request),
    status: "success",
    detail: `Signed out ${Number(res.changes)} other ${Number(res.changes) === 1 ? "device" : "devices"}`,
  });

  return Response.json({ revokedCount: Number(res.changes) });
}
