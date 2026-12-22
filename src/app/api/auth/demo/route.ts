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
import { maybeSweepSandboxes } from "@/lib/sandbox-cleanup";

const DemoSchema = z.object({
  role: z.enum(["customer", "courier"]),
});

async function ensureVisitorSandbox(sandboxId: string) {
  const db = await getDb();
  const custId = `usr-sbx-cust-${sandboxId}`;
  const courId = `usr-sbx-cour-${sandboxId}`;
  const nowIso = new Date().toISOString();

  const [existingUsers, existingOrd] = await Promise.all([
    db.all(`SELECT * FROM users WHERE id IN (?, ?)`, custId, courId),
    db.get(`SELECT id FROM orders WHERE sandbox_id = ? LIMIT 1`, sandboxId),
  ]);
  const hasCust = existingUsers.some((u) => String(u.id) === custId);
  const hasCour = existingUsers.some((u) => String(u.id) === courId);

  if (!hasCust || !hasCour || !existingOrd) {
    const custHash = hashPassword(crypto.randomBytes(24).toString("hex"));
    const courHash = hashPassword(crypto.randomBytes(24).toString("hex"));
    const orderId = `ORD-SBX-${sandboxId.slice(-6).toUpperCase()}`;
    const otp = generateOtp6();
    const sealCode = generateSealCode();
    const genesis = "GENESIS_00000000000000000000000000000000";
    const step = {
      title: "On the way",
      detail: "Picked up from the kitchen with the seal unbroken. Riding to you.",
      actorName: "Demo rider",
    };
    const evHash = computeEvidenceHash({
      orderId,
      seq: 1,
      stage: "IN_TRANSIT",
      ...step,
      actorRole: "courier",
      tempC: 69.2,
      tiltDeg: 1.1,
      sealStatus: "LOCKED_INTACT",
      evidenceType: "route_3d",
      createdAt: nowIso,
      prevHash: genesis,
    });

    await db.transaction(async (tx) => {
      if (!hasCust || !hasCour) {
        const userRows: string[] = [];
        const userParams: unknown[] = [];
        if (!hasCust) {
          userRows.push("(?, ?, ?, ?, 'customer', ?, '#ff6b2c', ?, 40.7252, -73.9978, 1, ?, ?)");
          userParams.push(
            custId,
            `demo-${sandboxId}@sandbox.corso.local`,
            "Demo customer",
            "+1 (212) 555-0100",
            custHash,
            "420 Mercer Terrace, SoHo",
            sandboxId,
            nowIso
          );
        }
        if (!hasCour) {
          userRows.push("(?, ?, ?, ?, 'courier', ?, '#22d3a6', ?, 40.7425, -73.9882, 1, ?, ?)");
          userParams.push(
            courId,
            `courier-${sandboxId}@sandbox.corso.local`,
            "Demo rider",
            "+1 (212) 555-0102",
            courHash,
            "Sandbox Mobile Hub, Manhattan",
            sandboxId,
            nowIso
          );
        }
        await tx.run(
          `INSERT INTO users (
            id, email, name, phone, role, password_hash, avatar_color,
            default_address, default_lat, default_lng, is_sandbox, sandbox_id, created_at
          ) VALUES ${userRows.join(", ")}
          ON CONFLICT (id) DO NOTHING`,
          ...userParams
        );
      }

      if (!existingOrd) {
        await tx.run(
          `INSERT INTO orders (
            id, customer_id, restaurant_id, courier_id, status,
            subtotal_cents, delivery_fee_cents, thermal_vault_fee_cents, tax_cents, tip_cents,
            discount_cents, total_cents, promo_code, payment_method, payment_last4, payment_status,
            delivery_address, delivery_instructions, drop_zone_type, delivery_lat, delivery_lng,
            delivery_otp, otp_verified, otp_attempts, otp_locked_until, is_sandbox, sandbox_id,
            seal_code, seal_intact, target_temp_c, current_temp_c,
            progress_pct, estimated_minutes_left, idempotency_key, pod_summary, rating, review_comment,
            created_at, updated_at, delivered_at
          ) VALUES (?, ?, 'rest-kurogane', ?, 'IN_TRANSIT', 2250, 299, 199, 200, 400, 0, 3348, NULL, 'card_tok', '4242', 'sandbox_auth', '420 Mercer Terrace, SoHo', 'Leave it with the front desk', 'lobby', 40.7252, -73.9978, ?, 0, 0, NULL, 1, ?, ?, 1, 70.5, 69.2, 68, 7, ?, NULL, NULL, NULL, ?, ?, NULL)
          ON CONFLICT (id) DO NOTHING`,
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

        await tx.run(
          `INSERT INTO order_items (
            id, order_id, menu_item_id, name, model_3d_type, quantity, unit_price_cents, modifiers_json, special_notes
          ) VALUES (?, ?, 'item-ramen-black', 'Kurogane Black Garlic Tonkotsu', 'ramen', 1, 2250, '[]', NULL)
          ON CONFLICT (id) DO NOTHING`,
          `oi-sbx-${sandboxId}`,
          orderId
        );
        await tx.run(
          `INSERT INTO order_evidence_events (
            id, order_id, seq, stage, title, detail, actor_role, actor_name,
            temp_c, tilt_deg, seal_status, evidence_type, metadata_json, prev_hash, event_hash, created_at
          ) VALUES (?, ?, 1, 'IN_TRANSIT', ?, ?, 'courier', ?, 69.2, 1.1, 'LOCKED_INTACT', 'route_3d', ?, ?, ?, ?)
          ON CONFLICT (id) DO NOTHING`,
          `ev-sbx-${sandboxId}-1`,
          orderId,
          step.title,
          step.detail,
          step.actorName,
          JSON.stringify({ sealCode, sandbox: true }),
          genesis,
          evHash,
          nowIso
        );
        await tx.run(
          `INSERT INTO order_telemetry_points (
            id, order_id, seq, progress_pct, lat, lng, altitude_m, speed_kmh,
            temp_c, humidity_pct, tilt_deg, g_force, recorded_at
          ) VALUES
            (?, ?, 1, 0, 40.7391, -73.9896, 11.4, 0, 70.5, 42.0, 0.2, 1.0, ?),
            (?, ?, 2, 34, 40.734, -73.992, 11.4, 25.4, 69.8, 42.0, 1.0, 1.04, ?),
            (?, ?, 3, 68, 40.729, -73.995, 11.4, 28.2, 69.2, 42.0, 1.1, 1.05, ?)
          ON CONFLICT (id) DO NOTHING`,
          `tel-sbx-${sandboxId}-1`,
          orderId,
          nowIso,
          `tel-sbx-${sandboxId}-2`,
          orderId,
          nowIso,
          `tel-sbx-${sandboxId}-3`,
          orderId,
          nowIso
        );
      }
    });
  }

  const targetRoleCust = existingUsers.find((u) => String(u.id) === custId);
  const targetRoleCour = existingUsers.find((u) => String(u.id) === courId);
  return { custId, courId, custRow: targetRoleCust, courRow: targetRoleCour };
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = await checkSharedRateLimit(`demo:${ip}`, 25, 5 * 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "That is a lot of demo accounts at once. Try again in a few minutes." },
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
      { error: "Demo accounts are for customers and riders only." },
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

  // Expire day-old sandboxes so demo traffic can't grow the database forever.
  await maybeSweepSandboxes(await getDb());

  const { custId, courId, custRow, courRow } = await ensureVisitorSandbox(sandboxId);
  const targetUserId = parsed.data.role === "customer" ? custId : courId;
  const cachedRow = parsed.data.role === "customer" ? custRow : courRow;

  const db = await getDb();
  const row = cachedRow ?? (await db.get(`SELECT * FROM users WHERE id = ?`, targetUserId));
  if (!row) {
    return Response.json({ error: "The demo account could not be opened. Try again in a moment." }, { status: 500 });
  }

  const user = mapUserRow(row);
  const [{ token, expiresAt }] = await Promise.all([
    createSessionForUser(user, request),
    recordAuditLog({
      userId: user.id,
      action: "DEMO_SANDBOX_LOGIN",
      resourceType: "auth",
      resourceId: sandboxId,
      ipAddress: ip,
      status: "success",
      detail: `Opened a demo ${user.role === "courier" ? "rider" : user.role} account`,
    }),
  ]);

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
