import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkSharedRateLimit,
  createSessionForUser,
  getClientIp,
  mapUserRow,
  recordAuditLog,
  SANDBOX_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { computeEvidenceHash, generateOtp6, generateSealCode, hashPassword } from "@/lib/security";

const DemoSchema = z.object({
  role: z.enum(["customer", "courier"]),
});

function ensureVisitorSandbox(sandboxId: string) {
  const db = getDb();
  const custId = `usr-sbx-cust-${sandboxId}`;
  const courId = `usr-sbx-cour-${sandboxId}`;
  const nowIso = new Date().toISOString();

  const existingCust = db.prepare(`SELECT id FROM users WHERE id = ?`).get(custId);
  if (!existingCust) {
    db.prepare(
      `INSERT INTO users (
        id, email, name, phone, role, password_hash, avatar_color,
        default_address, default_lat, default_lng, is_sandbox, sandbox_id, created_at
      ) VALUES (?, ?, ?, ?, 'customer', ?, '#ff6b2c', ?, 40.7252, -73.9978, 1, ?, ?)`
    ).run(
      custId,
      `demo-${sandboxId}@sandbox.corso.local`,
      "Sandbox Visitor (Customer)",
      "+1 (212) 555-0100",
      hashPassword(crypto.randomBytes(24).toString("hex")),
      "420 Mercer Terrace, Demo Suite, SoHo",
      sandboxId,
      nowIso
    );
  }

  const existingCour = db.prepare(`SELECT id FROM users WHERE id = ?`).get(courId);
  if (!existingCour) {
    db.prepare(
      `INSERT INTO users (
        id, email, name, phone, role, password_hash, avatar_color,
        default_address, default_lat, default_lng, is_sandbox, sandbox_id, created_at
      ) VALUES (?, ?, ?, ?, 'courier', ?, '#22d3a6', ?, 40.7425, -73.9882, 1, ?, ?)`
    ).run(
      courId,
      `courier-${sandboxId}@sandbox.corso.local`,
      "Sandbox Dispatcher (Courier)",
      "+1 (212) 555-0102",
      hashPassword(crypto.randomBytes(24).toString("hex")),
      "Sandbox Mobile Hub, Manhattan",
      sandboxId,
      nowIso
    );
  }

  // Ensure visitor has an isolated interactive sandbox order with valid SHA-256 evidence chain
  const existingOrd = db
    .prepare(`SELECT id FROM orders WHERE sandbox_id = ? LIMIT 1`)
    .get(sandboxId);
  if (!existingOrd) {
    const orderId = `ORD-SBX-${sandboxId.slice(-6).toUpperCase()}`;
    const otp = generateOtp6();
    const sealCode = generateSealCode();
    const genesis = "GENESIS_00000000000000000000000000000000";

    db.exec("BEGIN");
    try {
      db.prepare(
        `INSERT INTO orders (
          id, customer_id, restaurant_id, courier_id, status,
          subtotal_cents, delivery_fee_cents, thermal_vault_fee_cents, tax_cents, tip_cents,
          discount_cents, total_cents, promo_code, payment_method, payment_last4, payment_status,
          delivery_address, delivery_instructions, drop_zone_type, delivery_lat, delivery_lng,
          delivery_otp, otp_verified, otp_attempts, otp_locked_until, is_sandbox, sandbox_id,
          seal_code, seal_intact, target_temp_c, current_temp_c,
          progress_pct, estimated_minutes_left, idempotency_key, pod_summary, rating, review_comment,
          created_at, updated_at, delivered_at
        ) VALUES (?, ?, 'rest-kurogane', ?, 'IN_TRANSIT', 2250, 299, 199, 200, 400, 0, 3348, NULL, 'card_tok', '4242', 'sandbox_auth', '420 Mercer Terrace, Demo Suite, SoHo', 'Sandbox test drop-zone', 'lobby', 40.7252, -73.9978, ?, 0, 0, NULL, 1, ?, ?, 1, 70.5, 69.2, 68, 7, ?, NULL, NULL, NULL, ?, ?, NULL)`
      ).run(
        orderId,
        custId,
        courId,
        otp,
        sandboxId,
        sealCode,
        `sbx-idem-${sandboxId}`,
        nowIso,
        nowIso
      );

      db.prepare(
        `INSERT INTO order_items (
          id, order_id, menu_item_id, name, model_3d_type, quantity, unit_price_cents, modifiers_json, special_notes
        ) VALUES (?, ?, 'item-ramen-black', 'Kurogane Black Garlic Tonkotsu', 'ramen', 1, 2250, '[]', 'Sandbox thermal telemetry trial')`
      ).run(`oi-sbx-${sandboxId}`, orderId);

      const evHash = computeEvidenceHash({
        orderId,
        seq: 1,
        stage: "IN_TRANSIT",
        title: "Sandbox 3D Urban Transit Initialized",
        actorRole: "courier",
        tempC: 69.2,
        tiltDeg: 1.1,
        sealStatus: "LOCKED_INTACT",
        evidenceType: "route_3d",
        createdAt: nowIso,
        prevHash: genesis,
      });

      db.prepare(
        `INSERT INTO order_evidence_events (
          id, order_id, seq, stage, title, detail, actor_role, actor_name,
          temp_c, tilt_deg, seal_status, evidence_type, metadata_json, prev_hash, event_hash, created_at
        ) VALUES (?, ?, 1, 'IN_TRANSIT', 'Sandbox 3D Urban Transit Initialized', 'Isolated visitor demo pod active.', 'courier', 'Sandbox Dispatcher', 69.2, 1.1, 'LOCKED_INTACT', 'route_3d', ?, ?, ?, ?)`
      ).run(
        `ev-sbx-${sandboxId}-1`,
        orderId,
        JSON.stringify({ sealCode, sandbox: true }),
        genesis,
        evHash,
        nowIso
      );

      const pts = [
        { seq: 1, pct: 0, lat: 40.7391, lng: -73.9896, spd: 0, temp: 70.5, tilt: 0.2, g: 1.0 },
        { seq: 2, pct: 34, lat: 40.734, lng: -73.992, spd: 25.4, temp: 69.8, tilt: 1.0, g: 1.04 },
        { seq: 3, pct: 68, lat: 40.729, lng: -73.995, spd: 28.2, temp: 69.2, tilt: 1.1, g: 1.05 },
      ];
      for (const p of pts) {
        db.prepare(
          `INSERT INTO order_telemetry_points (
            id, order_id, seq, progress_pct, lat, lng, altitude_m, speed_kmh,
            temp_c, humidity_pct, tilt_deg, g_force, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, 11.4, ?, ?, 42.0, ?, ?, ?)`
        ).run(`tel-sbx-${sandboxId}-${p.seq}`, orderId, p.seq, p.pct, p.lat, p.lng, p.spd, p.temp, p.tilt, p.g, nowIso);
      }

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  return { custId, courId };
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = checkSharedRateLimit(`demo:${ip}`, 25, 5 * 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "Demo sandbox rate limit reached. Please wait shortly." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = DemoSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Demo mode permits only sandboxed customer and courier roles." },
      { status: 403 }
    );
  }

  const cookieHeader = request.headers.get("cookie") || "";
  const rawSbx = cookieHeader
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${SANDBOX_COOKIE_NAME}=`))
    ?.slice(SANDBOX_COOKIE_NAME.length + 1);
  const cleanExisting = rawSbx && /^[a-f0-9]{12,24}$/i.test(rawSbx) ? rawSbx : null;
  const sandboxId = cleanExisting || crypto.randomBytes(8).toString("hex");

  const { custId, courId } = ensureVisitorSandbox(sandboxId);
  const targetUserId = parsed.data.role === "customer" ? custId : courId;

  const db = getDb();
  const row = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetUserId);
  if (!row) {
    return Response.json({ error: "Sandbox setup failed" }, { status: 500 });
  }

  const user = mapUserRow(row);
  const { token, expiresAt } = createSessionForUser(user, request);

  recordAuditLog({
    userId: user.id,
    action: "DEMO_SANDBOX_LOGIN",
    resourceType: "auth",
    resourceId: sandboxId,
    ipAddress: ip,
    status: "success",
    detail: `Issued sandboxed ${user.role} session`,
  });

  const res = NextResponse.json({ user, sandboxId });
  res.cookies.set(sessionCookieOptions(expiresAt).name, token, sessionCookieOptions(expiresAt));
  res.cookies.set(SANDBOX_COOKIE_NAME, sandboxId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
