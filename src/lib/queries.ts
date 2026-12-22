import crypto from "node:crypto";
import { getDb } from "./db";
import { emitOrderUpdate } from "./event-bus";
import { recordAuditLog } from "./auth";
import { STATUS_LABEL } from "./order-status";
import {
  computeEvidenceHash,
  generateOtp6,
  generateSealCode,
  safeEqualString,
  verifyEvidenceChain,
} from "./security";
import type {
  AuditLogRecord,
  ChatAttachment,
  ChatChannel,
  ChatMessageRecord,
  ChatThreadRecord,
  Dish3DConfig,
  DishModifierOption,
  DropZoneType,
  MenuItem,
  Model3DType,
  OrderEvidenceEvent,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  OrderTelemetryPoint,
  PodSummary,
  PublicUser,
  Restaurant,
} from "./types";

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapRestaurantRow(row: Record<string, unknown>): Restaurant {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    cuisine: String(row.cuisine),
    tagline: String(row.tagline),
    description: String(row.description),
    rating: Number(row.rating),
    reviewCount: Number(row.review_count),
    etaMin: Number(row.eta_min),
    etaMax: Number(row.eta_max),
    deliveryFeeCents: Number(row.delivery_fee_cents),
    minOrderCents: Number(row.min_order_cents),
    kitchenLat: Number(row.kitchen_lat),
    kitchenLng: Number(row.kitchen_lng),
    district: String(row.district),
    accentColor: String(row.accent_color),
    thermalBadge: String(row.thermal_badge),
    isOpen: Boolean(row.is_open),
  };
}

export function mapMenuItemRow(row: Record<string, unknown>): MenuItem {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    restaurantName: row.restaurant_name ? String(row.restaurant_name) : undefined,
    restaurantSlug: row.restaurant_slug ? String(row.restaurant_slug) : undefined,
    name: String(row.name),
    slug: String(row.slug),
    category: String(row.category),
    description: String(row.description),
    priceCents: Number(row.price_cents),
    calories: Number(row.calories),
    proteinG: Number(row.protein_g),
    carbsG: Number(row.carbs_g),
    fatG: Number(row.fat_g),
    prepMinutes: Number(row.prep_minutes),
    targetTempC: Number(row.target_temp_c),
    dietaryTags: parseJson<string[]>(row.dietary_tags, []),
    allergens: parseJson<string[]>(row.allergens, []),
    model3dType: String(row.model_3d_type) as Model3DType,
    model3dConfig: parseJson<Dish3DConfig>(row.model_3d_config, {
      primaryColor: "#ff6b2c",
      secondaryColor: "#f5f1e8",
      accentColor: "#22d3a6",
      garnishColor: "#4ade80",
      steamIntensity: 0.6,
      explodedLayers: [],
    }),
    modifiers: parseJson<DishModifierOption[]>(row.modifiers_json, []),
    isFeatured: Boolean(row.is_featured),
    isAvailable: Boolean(row.is_available),
  };
}

export async function listRestaurants(): Promise<Restaurant[]> {
  const db = await getDb();
  const rows = await db.all(`SELECT * FROM restaurants ORDER BY rating DESC`);
  return rows.map(mapRestaurantRow);
}

export async function getRestaurantBySlug(slug: string): Promise<Restaurant | null> {
  const db = await getDb();
  const row = await db.get(`SELECT * FROM restaurants WHERE slug = ?`, slug);
  return row ? mapRestaurantRow(row) : null;
}

export async function listMenuItems(filters?: {
  restaurantId?: string;
  search?: string;
  tag?: string;
  model3dType?: string;
  featuredOnly?: boolean;
}): Promise<MenuItem[]> {
  const db = await getDb();
  const clauses: string[] = ["m.is_available = 1"];
  const params: Array<string | number> = [];

  if (filters?.restaurantId) {
    clauses.push("m.restaurant_id = ?");
    params.push(filters.restaurantId);
  }
  if (filters?.model3dType) {
    clauses.push("m.model_3d_type = ?");
    params.push(filters.model3dType);
  }
  if (filters?.featuredOnly) {
    clauses.push("m.is_featured = 1");
  }
  if (filters?.search) {
    const q = `%${filters.search.toLowerCase()}%`;
    clauses.push("(LOWER(m.name) LIKE ? OR LOWER(m.description) LIKE ? OR LOWER(r.name) LIKE ?)");
    params.push(q, q, q);
  }

  const sql = `
    SELECT m.*, r.name AS restaurant_name, r.slug AS restaurant_slug
    FROM menu_items m
    JOIN restaurants r ON r.id = m.restaurant_id
    WHERE ${clauses.join(" AND ")}
    ORDER BY m.is_featured DESC, m.name ASC
  `;
  const rows = await db.all(sql, ...params);
  let items = rows.map(mapMenuItemRow);
  if (filters?.tag) {
    const needle = filters.tag.toLowerCase();
    items = items.filter((it) =>
      it.dietaryTags.some((t) => t.toLowerCase().includes(needle))
    );
  }
  return items;
}

export async function getPromoByCode(code: string) {
  const db = await getDb();
  const row = await db.get(
    `SELECT * FROM promo_codes WHERE UPPER(code) = UPPER(?) AND active = 1`,
    code.trim()
  );
  if (!row) return null;
  return {
    code: String(row.code),
    discountType: String(row.discount_type) as "percent" | "flat_cents" | "free_delivery",
    discountValue: Number(row.discount_value),
    minSubtotalCents: Number(row.min_subtotal_cents),
    description: String(row.description),
  };
}

/** The codes that work today, in the words the assistant uses for them. */
export async function listPromoCodes(): Promise<Array<{ code: string; description: string }>> {
  const db = await getDb();
  const rows = await db.all(`SELECT code, description FROM promo_codes WHERE active = 1 ORDER BY code`);
  return rows.map((r) => ({ code: String(r.code), description: String(r.description) }));
}

export async function calculateDiscountCents(
  promoCode: string | null | undefined,
  subtotalCents: number,
  deliveryFeeCents: number
): Promise<{ promoCode: string | null; discountCents: number; description: string | null }> {
  if (!promoCode || !promoCode.trim()) {
    return { promoCode: null, discountCents: 0, description: null };
  }
  const promo = await getPromoByCode(promoCode);
  if (!promo || subtotalCents < promo.minSubtotalCents) {
    return { promoCode: null, discountCents: 0, description: null };
  }
  let discountCents = 0;
  if (promo.discountType === "percent") {
    discountCents = Math.round((subtotalCents * promo.discountValue) / 100);
  } else if (promo.discountType === "flat_cents") {
    discountCents = Math.min(subtotalCents, promo.discountValue);
  } else if (promo.discountType === "free_delivery") {
    discountCents = deliveryFeeCents;
  }
  return { promoCode: promo.code, discountCents, description: promo.description };
}

async function hydrateOrderRow(
  row: Record<string, unknown>,
  viewer: PublicUser
): Promise<OrderRecord> {
  const db = await getDb();
  const orderId = String(row.id);

  const [itemRows, evRows, telRows] = await Promise.all([
    db.all(`SELECT * FROM order_items WHERE order_id = ?`, orderId),
    db.all(`SELECT * FROM order_evidence_events WHERE order_id = ? ORDER BY seq ASC`, orderId),
    db.all(`SELECT * FROM order_telemetry_points WHERE order_id = ? ORDER BY seq ASC`, orderId),
  ]);
  const items: OrderItemRecord[] = itemRows.map((it) => ({
    id: String(it.id),
    orderId: String(it.order_id),
    menuItemId: String(it.menu_item_id),
    name: String(it.name),
    model3dType: String(it.model_3d_type) as Model3DType,
    quantity: Number(it.quantity),
    unitPriceCents: Number(it.unit_price_cents),
    modifiers: parseJson<DishModifierOption[]>(it.modifiers_json, []),
    specialNotes: it.special_notes ? String(it.special_notes) : null,
  }));

  const evidenceEvents: OrderEvidenceEvent[] = evRows.map((ev) => ({
    id: String(ev.id),
    orderId: String(ev.order_id),
    seq: Number(ev.seq),
    stage: String(ev.stage) as OrderStatus,
    title: String(ev.title),
    detail: String(ev.detail),
    actorRole: String(ev.actor_role),
    actorName: String(ev.actor_name),
    tempC: Number(ev.temp_c),
    tiltDeg: Number(ev.tilt_deg),
    sealStatus: String(ev.seal_status),
    evidenceType: String(ev.evidence_type) as OrderEvidenceEvent["evidenceType"],
    metadata: parseJson<Record<string, unknown>>(ev.metadata_json, {}),
    prevHash: String(ev.prev_hash),
    eventHash: String(ev.event_hash),
    createdAt: String(ev.created_at),
  }));

  const telemetryPoints: OrderTelemetryPoint[] = telRows.map((t) => ({
    id: String(t.id),
    orderId: String(t.order_id),
    seq: Number(t.seq),
    progressPct: Number(t.progress_pct),
    lat: Number(t.lat),
    lng: Number(t.lng),
    altitudeM: Number(t.altitude_m),
    speedKmh: Number(t.speed_kmh),
    tempC: Number(t.temp_c),
    humidityPct: Number(t.humidity_pct),
    tiltDeg: Number(t.tilt_deg),
    gForce: Number(t.g_force),
    recordedAt: String(t.recorded_at),
  }));

  const canSeeOtp =
    viewer.id === String(row.customer_id) || viewer.role === "admin";

  return {
    id: orderId,
    customerId: String(row.customer_id),
    customerName: row.customer_name ? String(row.customer_name) : undefined,
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    restaurantSlug: String(row.restaurant_slug),
    restaurantDistrict: String(row.restaurant_district),
    kitchenLat: Number(row.kitchen_lat),
    kitchenLng: Number(row.kitchen_lng),
    courierId: row.courier_id ? String(row.courier_id) : null,
    courierName: row.courier_name ? String(row.courier_name) : null,
    status: String(row.status) as OrderStatus,
    subtotalCents: Number(row.subtotal_cents),
    deliveryFeeCents: Number(row.delivery_fee_cents),
    thermalVaultFeeCents: Number(row.thermal_vault_fee_cents),
    taxCents: Number(row.tax_cents),
    tipCents: Number(row.tip_cents),
    discountCents: Number(row.discount_cents),
    totalCents: Number(row.total_cents),
    promoCode: row.promo_code ? String(row.promo_code) : null,
    paymentMethod: String(row.payment_method),
    paymentLast4: row.payment_last4 ? String(row.payment_last4) : null,
    paymentStatus: String(row.payment_status),
    deliveryAddress: String(row.delivery_address),
    deliveryInstructions: row.delivery_instructions
      ? String(row.delivery_instructions)
      : null,
    dropZoneType: String(row.drop_zone_type) as DropZoneType,
    deliveryLat: Number(row.delivery_lat),
    deliveryLng: Number(row.delivery_lng),
    deliveryOtp: canSeeOtp ? String(row.delivery_otp) : undefined,
    otpVerified: Boolean(row.otp_verified),
    otpAttempts: Number(row.otp_attempts ?? 0),
    otpLocked: Boolean(
      Number(row.otp_attempts ?? 0) >= 5 ||
        (row.otp_locked_until && Date.parse(String(row.otp_locked_until)) > Date.now())
    ),
    isSandbox: Boolean(row.is_sandbox),
    sandboxId: row.sandbox_id ? String(row.sandbox_id) : null,
    sealCode: String(row.seal_code),
    sealIntact: Boolean(row.seal_intact),
    targetTempC: Number(row.target_temp_c),
    currentTempC: Number(row.current_temp_c),
    progressPct: Number(row.progress_pct),
    estimatedMinutesLeft: Number(row.estimated_minutes_left),
    podSummary: row.pod_summary ? parseJson<PodSummary | null>(row.pod_summary, null) : null,
    rating: row.rating !== null ? Number(row.rating) : null,
    reviewComment: row.review_comment ? String(row.review_comment) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deliveredAt: row.delivered_at ? String(row.delivered_at) : null,
    items,
    evidenceEvents,
    telemetryPoints,
    chainVerified: verifyEvidenceChain(evidenceEvents),
  };
}

export function canAccessOrder(
  orderCustomerId: string,
  viewer: PublicUser,
  orderSandboxId?: string | null
): boolean {
  if (viewer.isSandbox) {
    return Boolean(
      viewer.sandboxId && orderSandboxId && orderSandboxId === viewer.sandboxId
    );
  }
  if (viewer.role === "customer") {
    return !orderSandboxId && orderCustomerId === viewer.id;
  }
  return ["courier", "merchant", "support_agent", "admin"].includes(viewer.role);
}

export async function listOrdersForViewer(viewer: PublicUser): Promise<OrderRecord[]> {
  const db = await getDb();
  const baseQuery = `
    SELECT o.*,
      c.name AS customer_name,
      r.name AS restaurant_name,
      r.slug AS restaurant_slug,
      r.district AS restaurant_district,
      r.kitchen_lat AS kitchen_lat,
      r.kitchen_lng AS kitchen_lng,
      cr.name AS courier_name
    FROM orders o
    JOIN users c ON c.id = o.customer_id
    JOIN restaurants r ON r.id = o.restaurant_id
    LEFT JOIN users cr ON cr.id = o.courier_id
  `;

  const rows = viewer.isSandbox
    ? await db.all(
        `${baseQuery} WHERE o.sandbox_id = ? ORDER BY o.created_at DESC`,
        viewer.sandboxId || "__none__"
      )
    : viewer.role === "customer"
      ? await db.all(
          `${baseQuery} WHERE o.customer_id = ? AND o.is_sandbox = 0 ORDER BY o.created_at DESC`,
          viewer.id
        )
      : await db.all(
          `${baseQuery} WHERE o.is_sandbox = 0 ORDER BY o.created_at DESC`
        );

  return Promise.all(rows.map((r) => hydrateOrderRow(r, viewer)));
}

export async function getOrderByIdForViewer(
  orderId: string,
  viewer: PublicUser
): Promise<{ order: OrderRecord | null; forbidden: boolean }> {
  const db = await getDb();
  const row = await db.get(
    `SELECT o.*,
        c.name AS customer_name,
        r.name AS restaurant_name,
        r.slug AS restaurant_slug,
        r.district AS restaurant_district,
        r.kitchen_lat AS kitchen_lat,
        r.kitchen_lng AS kitchen_lng,
        cr.name AS courier_name
      FROM orders o
      JOIN users c ON c.id = o.customer_id
      JOIN restaurants r ON r.id = o.restaurant_id
      LEFT JOIN users cr ON cr.id = o.courier_id
      WHERE o.id = ?`,
    orderId
  );

  if (!row) return { order: null, forbidden: false };
  if (
    !canAccessOrder(
      String(row.customer_id),
      viewer,
      row.sandbox_id ? String(row.sandbox_id) : null
    )
  ) {
    return { order: null, forbidden: true };
  }
  return { order: await hydrateOrderRow(row, viewer), forbidden: false };
}

export interface CreateOrderInput {
  restaurantId: string;
  items: Array<{
    menuItemId: string;
    quantity: number;
    modifierIds: string[];
    specialNotes?: string;
  }>;
  deliveryAddress: string;
  deliveryInstructions?: string;
  dropZoneType: DropZoneType;
  deliveryLat: number;
  deliveryLng: number;
  tipCents: number;
  thermalVaultUpgrade: boolean;
  promoCode?: string;
  paymentMethod: "card_tok" | "wallet_pay" | "cod";
  paymentLast4?: string;
  idempotencyKey?: string;
}

export async function createOrderFromCheckout(
  user: PublicUser,
  input: CreateOrderInput,
  ipAddress: string
): Promise<{ order: OrderRecord; deduplicated: boolean }> {
  const db = await getDb();

  // Idempotency protection
  if (input.idempotencyKey) {
    const existing = await db.get(
      `SELECT id, customer_id FROM orders WHERE idempotency_key = ?`,
      input.idempotencyKey
    );
    if (existing) {
      if (String(existing.customer_id) !== user.id) {
        throw new Error("IDEMPOTENCY_CONFLICT");
      }
      const fetched = await getOrderByIdForViewer(String(existing.id), user);
      if (fetched.order) {
        return { order: fetched.order, deduplicated: true };
      }
    }
  }

  const restaurantRow = await db.get(
    `SELECT * FROM restaurants WHERE id = ? AND is_open = 1`,
    input.restaurantId
  );
  if (!restaurantRow) {
    throw new Error("RESTAURANT_NOT_FOUND");
  }
  const restaurant = mapRestaurantRow(restaurantRow);

  if (!input.items || input.items.length === 0) {
    throw new Error("EMPTY_ORDER");
  }

  let subtotalCents = 0;
  let weightedTempSum = 0;
  let totalQty = 0;
  const resolvedItems: Array<{
    menuItem: MenuItem;
    quantity: number;
    modifiers: DishModifierOption[];
    unitPriceCents: number;
    specialNotes: string | null;
  }> = [];

  for (const reqItem of input.items) {
    const row = await db.get(
      `SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ? AND is_available = 1`,
      reqItem.menuItemId,
      restaurant.id
    );
    if (!row) {
      throw new Error(`MENU_ITEM_INVALID:${reqItem.menuItemId}`);
    }
    const menuItem = mapMenuItemRow(row);
    const chosenModifiers = menuItem.modifiers.filter((m) =>
      reqItem.modifierIds.includes(m.id)
    );
    const modTotal = chosenModifiers.reduce((acc, m) => acc + m.priceCents, 0);
    const unitPriceCents = menuItem.priceCents + modTotal;
    subtotalCents += unitPriceCents * reqItem.quantity;
    weightedTempSum += menuItem.targetTempC * reqItem.quantity;
    totalQty += reqItem.quantity;

    resolvedItems.push({
      menuItem,
      quantity: reqItem.quantity,
      modifiers: chosenModifiers,
      unitPriceCents,
      specialNotes: reqItem.specialNotes?.slice(0, 240) || null,
    });
  }

  const targetTempC = Number((weightedTempSum / Math.max(1, totalQty)).toFixed(1));
  const deliveryFeeCents = restaurant.deliveryFeeCents;
  const thermalVaultFeeCents = input.thermalVaultUpgrade ? 199 : 150;
  const promoResult = await calculateDiscountCents(
    input.promoCode,
    subtotalCents,
    deliveryFeeCents
  );
  const taxableBase = Math.max(0, subtotalCents - promoResult.discountCents);
  const taxCents = Math.round(taxableBase * 0.08875);
  const totalCents = Math.max(
    0,
    subtotalCents +
      deliveryFeeCents +
      thermalVaultFeeCents +
      taxCents +
      input.tipCents -
      promoResult.discountCents
  );

  const nowIso = new Date().toISOString();
  const orderNum = crypto.randomInt(1000, 9999);
  const orderId = `ORD-2026-${orderNum}${crypto.randomBytes(1).toString("hex").toUpperCase()}`;
  const otp = generateOtp6();
  const sealCode = generateSealCode();

  await db.transaction(async (tx) => {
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
      ) VALUES (?, ?, ?, NULL, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?, ?, 1, ?, ?, 5, ?, ?, NULL, NULL, NULL, ?, ?, NULL)`,
      orderId,
      user.id,
      restaurant.id,
      subtotalCents,
      deliveryFeeCents,
      thermalVaultFeeCents,
      taxCents,
      input.tipCents,
      promoResult.discountCents,
      totalCents,
      promoResult.promoCode,
      input.paymentMethod,
      input.paymentLast4 || (input.paymentMethod === "cod" ? null : "4242"),
      input.paymentMethod === "cod" ? "pay_on_delivery" : "authorized_settled",
      input.deliveryAddress,
      input.deliveryInstructions || null,
      input.dropZoneType,
      input.deliveryLat,
      input.deliveryLng,
      otp,
      user.isSandbox ? 1 : 0,
      user.sandboxId || null,
      sealCode,
      targetTempC,
      targetTempC,
      restaurant.etaMax,
      input.idempotencyKey || null,
      nowIso,
      nowIso
    );

    const insertItemSql = `INSERT INTO order_items (
        id, order_id, menu_item_id, name, model_3d_type, quantity, unit_price_cents, modifiers_json, special_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    for (const ri of resolvedItems) {
      await tx.run(
        insertItemSql,
        `oi-${crypto.randomUUID().slice(0, 8)}`,
        orderId,
        ri.menuItem.id,
        ri.menuItem.name,
        ri.menuItem.model3dType,
        ri.quantity,
        ri.unitPriceCents,
        JSON.stringify(ri.modifiers),
        ri.specialNotes
      );
    }

    const prevHash = "GENESIS_00000000000000000000000000000000";
    const evTitle = "Order placed";
    const evDetail = `${restaurant.name} has your order. The box will be closed with seal ${sealCode}.`;
    const evHash = computeEvidenceHash({
      orderId,
      seq: 1,
      stage: "PLACED",
      title: evTitle,
      detail: evDetail,
      actorRole: user.role,
      actorName: user.name,
      tempC: targetTempC,
      tiltDeg: 0,
      sealStatus: "PENDING_SEAL",
      evidenceType: "prep_3d",
      createdAt: nowIso,
      prevHash,
    });

    await tx.run(
      `INSERT INTO order_evidence_events (
        id, order_id, seq, stage, title, detail, actor_role, actor_name,
        temp_c, tilt_deg, seal_status, evidence_type, metadata_json, prev_hash, event_hash, created_at
      ) VALUES (?, ?, 1, 'PLACED', ?, ?, ?, ?, ?, 0, 'PENDING_SEAL', 'prep_3d', ?, ?, ?, ?)`,
      `ev-${orderId}-1`,
      orderId,
      evTitle,
      evDetail,
      user.role,
      user.name,
      targetTempC,
      JSON.stringify({
        totalCents,
        promoCode: promoResult.promoCode,
        sealCode,
        dropZoneType: input.dropZoneType,
      }),
      prevHash,
      evHash,
      nowIso
    );

    await tx.run(
      `INSERT INTO order_telemetry_points (
        id, order_id, seq, progress_pct, lat, lng, altitude_m, speed_kmh,
        temp_c, humidity_pct, tilt_deg, g_force, recorded_at
      ) VALUES (?, ?, 1, 0, ?, ?, 11.2, 0, ?, 40.0, 0.0, 1.0, ?)`,
      `tel-${orderId}-1`,
      orderId,
      restaurant.kitchenLat,
      restaurant.kitchenLng,
      targetTempC,
      nowIso
    );
  });

  await recordAuditLog({
    userId: user.id,
    action: "ORDER_CREATED",
    resourceType: "order",
    resourceId: orderId,
    ipAddress,
    status: "success",
    detail: `Placed ${orderId} for $${(totalCents / 100).toFixed(2)}`,
  });

  const created = (await getOrderByIdForViewer(orderId, user)).order!;
  await emitOrderUpdate(orderId, created);
  return { order: created, deduplicated: false };
}

const NEXT_STAGE_MAP: Record<OrderStatus, OrderStatus | null> = {
  PLACED: "CONFIRMED",
  CONFIRMED: "PREPARING",
  PREPARING: "QUALITY_SEALED",
  QUALITY_SEALED: "PICKED_UP",
  PICKED_UP: "IN_TRANSIT",
  IN_TRANSIT: "ARRIVING",
  ARRIVING: "DELIVERED",
  DELIVERED: null,
  CANCELLED: null,
};

const STAGE_META: Record<
  Exclude<OrderStatus, "CANCELLED">,
  {
    progressPct: number;
    etaMinLeft: number;
    title: string;
    detail: string;
    sealStatus: string;
    evidenceType: OrderEvidenceEvent["evidenceType"];
    speedKmh: number;
  }
> = {
  PLACED: {
    progressPct: 5,
    etaMinLeft: 26,
    title: "Order placed",
    detail: "The kitchen has your order.",
    sealStatus: "PENDING_SEAL",
    evidenceType: "prep_3d",
    speedKmh: 0,
  },
  CONFIRMED: {
    progressPct: 16,
    etaMinLeft: 22,
    title: "Accepted",
    detail: "The chef has accepted it and is warming the box.",
    sealStatus: "PENDING_SEAL",
    evidenceType: "prep_3d",
    speedKmh: 0,
  },
  PREPARING: {
    progressPct: 30,
    etaMinLeft: 17,
    title: "Cooking",
    detail: "Your food is being cooked now.",
    sealStatus: "PENDING_SEAL",
    evidenceType: "prep_3d",
    speedKmh: 0,
  },
  QUALITY_SEALED: {
    progressPct: 44,
    etaMinLeft: 13,
    title: "Sealed",
    detail: "Packed hot, closed and sealed at the kitchen.",
    sealStatus: "LOCKED_INTACT",
    evidenceType: "thermal_seal_3d",
    speedKmh: 0,
  },
  PICKED_UP: {
    progressPct: 54,
    etaMinLeft: 10,
    title: "Picked up",
    detail: "The rider checked the seal and set off.",
    sealStatus: "LOCKED_INTACT",
    evidenceType: "route_3d",
    speedKmh: 22.5,
  },
  IN_TRANSIT: {
    progressPct: 76,
    etaMinLeft: 5,
    title: "On the way",
    detail: "Riding to you. The box is level and holding its temperature.",
    sealStatus: "LOCKED_INTACT",
    evidenceType: "route_3d",
    speedKmh: 29.8,
  },
  ARRIVING: {
    progressPct: 92,
    etaMinLeft: 2,
    title: "Arriving",
    detail: "The rider is at your street. Have your code ready.",
    sealStatus: "LOCKED_INTACT",
    evidenceType: "otp_handshake",
    speedKmh: 8.4,
  },
  DELIVERED: {
    progressPct: 100,
    etaMinLeft: 0,
    title: "Delivered",
    detail: "The code matched and the seal was unbroken.",
    sealStatus: "VERIFIED_DELIVERED",
    evidenceType: "lidar_pod_3d",
    speedKmh: 0,
  },
};

export async function advanceOrderStage(params: {
  orderId: string;
  actor: PublicUser;
  targetStage?: OrderStatus;
  otpInput?: string;
  courierNote?: string;
  actorLabelOverride?: string;
  ipAddress?: string;
  isSandboxSimulation?: boolean;
}): Promise<{ order: OrderRecord; error?: string; statusCode?: number }> {
  const db = await getDb();
  const row = await db.get(
    `SELECT o.*, r.kitchen_lat, r.kitchen_lng
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = ?`,
    params.orderId
  );

  if (!row) {
    return { order: null as unknown as OrderRecord, error: "There is no order with this number.", statusCode: 404 };
  }

  // Cross-sandbox tenant guard
  if (params.actor.isSandbox) {
    const ordSbx = row.sandbox_id ? String(row.sandbox_id) : null;
    if (!params.actor.sandboxId || ordSbx !== params.actor.sandboxId) {
      return {
        order: null as unknown as OrderRecord,
        error: "This order belongs to someone else.",
        statusCode: 403,
      };
    }
  }

  const currentStatus = String(row.status) as OrderStatus;
  if (currentStatus === "DELIVERED" || currentStatus === "CANCELLED") {
    return {
      order: null as unknown as OrderRecord,
      error: `This order is already ${STATUS_LABEL[currentStatus].toLowerCase()}.`,
      statusCode: 409,
    };
  }

  const nextStatus = params.targetStage || NEXT_STAGE_MAP[currentStatus];
  if (!nextStatus || nextStatus === "CANCELLED") {
    return {
      order: null as unknown as OrderRecord,
      error: "That is not a step an order can take.",
      statusCode: 422,
    };
  }

  // 1. Strict Role-Based Transition Matrix FIRST (AuthZ before sequence checks)
  const merchantStages: OrderStatus[] = ["CONFIRMED", "PREPARING", "QUALITY_SEALED"];
  const courierStages: OrderStatus[] = ["PICKED_UP", "IN_TRANSIT", "ARRIVING", "DELIVERED"];

  if (!params.isSandboxSimulation) {
    if (params.actor.role === "customer" || params.actor.role === "support_agent") {
      await recordAuditLog({
        userId: params.actor.id,
        action: "ORDER_TRANSITION_ROLE_DENIED",
        resourceType: "order",
        resourceId: params.orderId,
        ipAddress: params.ipAddress,
        status: "denied",
        detail: `A ${params.actor.role.replace("_", " ")} account tried to mark ${params.orderId} as ${STATUS_LABEL[nextStatus].toLowerCase()}`,
      });
      return {
        order: null as unknown as OrderRecord,
        error: "Only the kitchen and the rider can move an order on.",
        statusCode: 403,
      };
    }
    if (params.actor.role === "merchant" && !merchantStages.includes(nextStatus)) {
      return {
        order: null as unknown as OrderRecord,
        error: "Kitchens can accept, cook and seal an order. The rider does the rest.",
        statusCode: 403,
      };
    }
    if (params.actor.role === "courier" && !courierStages.includes(nextStatus)) {
      return {
        order: null as unknown as OrderRecord,
        error: "Riders can pick up, ride and hand over. The kitchen does the rest.",
        statusCode: 403,
      };
    }
  }

  // 2. Enforce strictly sequential forward progression
  const orderedStages: OrderStatus[] = [
    "PLACED",
    "CONFIRMED",
    "PREPARING",
    "QUALITY_SEALED",
    "PICKED_UP",
    "IN_TRANSIT",
    "ARRIVING",
    "DELIVERED",
  ];
  const curIdx = orderedStages.indexOf(currentStatus);
  const nextIdx = orderedStages.indexOf(nextStatus);
  if (nextIdx !== curIdx + 1) {
    return {
      order: null as unknown as OrderRecord,
      error: `An order cannot go from ${STATUS_LABEL[currentStatus].toLowerCase()} straight to ${STATUS_LABEL[nextStatus].toLowerCase()}.`,
      statusCode: 422,
    };
  }

  // Mandatory 6-digit OTP verification + 5-attempt lockout on DELIVERED
  let otpVerified = Boolean(row.otp_verified);
  if (nextStatus === "DELIVERED") {
    const lockedUntil = row.otp_locked_until ? Date.parse(String(row.otp_locked_until)) : 0;
    const priorAttempts = Number(row.otp_attempts ?? 0);
    if (priorAttempts >= 5 || (lockedUntil && lockedUntil > Date.now())) {
      await recordAuditLog({
        userId: params.actor.id,
        action: "DELIVERY_OTP_LOCKED",
        resourceType: "order",
        resourceId: params.orderId,
        ipAddress: params.ipAddress,
        status: "denied",
        detail: `${params.orderId} is locked after five wrong delivery codes`,
      });
      return {
        order: null as unknown as OrderRecord,
        error: "Five wrong codes, so this delivery is locked. Ask support to help.",
        statusCode: 423,
      };
    }

    const supplied = params.otpInput?.trim() || "";
    if (!supplied) {
      return {
        order: null as unknown as OrderRecord,
        error: "Type the customer's six-digit code to hand over.",
        statusCode: 422,
      };
    }

    const storedOtp = String(row.delivery_otp);
    if (!safeEqualString(supplied, storedOtp)) {
      const nextAttempts = priorAttempts + 1;
      const shouldLock = nextAttempts >= 5;
      const lockUntilIso = shouldLock
        ? new Date(Date.now() + 30 * 60_000).toISOString()
        : null;
      await db.run(
        `UPDATE orders SET otp_attempts = ?, otp_locked_until = COALESCE(?, otp_locked_until), updated_at = ? WHERE id = ?`,
        nextAttempts,
        lockUntilIso,
        new Date().toISOString(),
        params.orderId
      );

      await recordAuditLog({
        userId: params.actor.id,
        action: shouldLock ? "DELIVERY_OTP_LOCKED" : "DELIVERY_OTP_MISMATCH",
        resourceType: "order",
        resourceId: params.orderId,
        ipAddress: params.ipAddress,
        status: "denied",
        detail: shouldLock
          ? `${params.orderId} is locked after ${nextAttempts} wrong delivery codes`
          : `Wrong delivery code for ${params.orderId}, try ${nextAttempts} of 5`,
      });
      return {
        order: null as unknown as OrderRecord,
        error: shouldLock
          ? "Five wrong codes, so this delivery is locked. Ask support to help."
          : `Wrong code. ${5 - nextAttempts} more ${nextAttempts === 4 ? "try" : "tries"} before it locks.`,
        statusCode: shouldLock ? 423 : 422,
      };
    }
    otpVerified = true;
  }

  const meta = STAGE_META[nextStatus as Exclude<OrderStatus, "CANCELLED">];
  const lastEv = await db.get(
    `SELECT seq, event_hash FROM order_evidence_events WHERE order_id = ? ORDER BY seq DESC LIMIT 1`,
    params.orderId
  );
  const nextSeq = lastEv ? Number(lastEv.seq) + 1 : 1;
  const prevHash = lastEv
    ? String(lastEv.event_hash)
    : "GENESIS_00000000000000000000000000000000";

  const targetTempC = Number(row.target_temp_c);
  const jitter = targetTempC > 30 ? -0.4 - (nextSeq % 3) * 0.25 : 0.1 + (nextSeq % 2) * 0.1;
  const newTempC = Number((targetTempC + jitter).toFixed(1));
  const tiltDeg =
    nextStatus === "IN_TRANSIT" || nextStatus === "PICKED_UP"
      ? Number((1.1 + (nextSeq % 4) * 0.35).toFixed(2))
      : Number((0.2 + (nextSeq % 2) * 0.15).toFixed(2));

  const nowIso = new Date().toISOString();
  const actorName = params.actorLabelOverride || params.actor.name;
  const actorRole = params.actorLabelOverride ? "dispatch_simulator" : params.actor.role;

  // Assign courier on pickup if unassigned
  let courierId = row.courier_id ? String(row.courier_id) : null;
  if (
    !courierId &&
    ["PICKED_UP", "IN_TRANSIT", "ARRIVING", "DELIVERED"].includes(nextStatus)
  ) {
    courierId = params.actor.role === "courier" ? params.actor.id : "usr-courier-1";
  }

  const podSummary: PodSummary | null =
    nextStatus === "DELIVERED"
      ? {
          dropZoneType: String(row.drop_zone_type) as DropZoneType,
          parcelDimensionsCm: [32, 24, 15],
          placementOffsetMeters: [0.28, -0.14],
          lidarConfidencePct: 99.6,
          courierNote:
            params.courierNote?.trim() ||
            `The code matched and seal ${String(row.seal_code)} was unbroken at the door.`,
          snapshotCode: `POD-3D-${params.orderId.slice(-4)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
          capturedAt: nowIso,
        }
      : null;

  const detail = podSummary ? podSummary.courierNote : meta.detail;
  const eventHash = computeEvidenceHash({
    orderId: params.orderId,
    seq: nextSeq,
    stage: nextStatus,
    title: meta.title,
    detail,
    actorRole,
    actorName,
    tempC: newTempC,
    tiltDeg,
    sealStatus: meta.sealStatus,
    evidenceType: meta.evidenceType,
    createdAt: nowIso,
    prevHash,
  });

  // Compute interpolated geo-coordinates along route
  const routeFrac =
    ["PLACED", "CONFIRMED", "PREPARING", "QUALITY_SEALED"].includes(nextStatus)
      ? 0
      : nextStatus === "PICKED_UP"
        ? 0.22
        : nextStatus === "IN_TRANSIT"
          ? 0.66
          : nextStatus === "ARRIVING"
            ? 0.92
            : 1.0;

  const kLat = Number(row.kitchen_lat);
  const kLng = Number(row.kitchen_lng);
  const dLat = Number(row.delivery_lat);
  const dLng = Number(row.delivery_lng);
  const curLat = Number((kLat + (dLat - kLat) * routeFrac).toFixed(6));
  const curLng = Number((kLng + (dLng - kLng) * routeFrac).toFixed(6));

  const lastTel = await db.get(
    `SELECT seq FROM order_telemetry_points WHERE order_id = ? ORDER BY seq DESC LIMIT 1`,
    params.orderId
  );
  const nextTelSeq = lastTel ? Number(lastTel.seq) + 1 : 1;

  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE orders SET
        status = ?,
        courier_id = ?,
        current_temp_c = ?,
        progress_pct = ?,
        estimated_minutes_left = ?,
        otp_verified = ?,
        pod_summary = COALESCE(?, pod_summary),
        updated_at = ?,
        delivered_at = COALESCE(?, delivered_at)
       WHERE id = ?`,
      nextStatus,
      courierId,
      newTempC,
      meta.progressPct,
      meta.etaMinLeft,
      otpVerified ? 1 : 0,
      podSummary ? JSON.stringify(podSummary) : null,
      nowIso,
      nextStatus === "DELIVERED" ? nowIso : null,
      params.orderId
    );

    await tx.run(
      `INSERT INTO order_evidence_events (
        id, order_id, seq, stage, title, detail, actor_role, actor_name,
        temp_c, tilt_deg, seal_status, evidence_type, metadata_json, prev_hash, event_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `ev-${params.orderId}-${nextSeq}`,
      params.orderId,
      nextSeq,
      nextStatus,
      meta.title,
      detail,
      actorRole,
      actorName,
      newTempC,
      tiltDeg,
      meta.sealStatus,
      meta.evidenceType,
      JSON.stringify(
        podSummary || {
          sealCode: String(row.seal_code),
          routeProgressPct: meta.progressPct,
          speedKmh: meta.speedKmh,
        }
      ),
      prevHash,
      eventHash,
      nowIso
    );

    await tx.run(
      `INSERT INTO order_telemetry_points (
        id, order_id, seq, progress_pct, lat, lng, altitude_m, speed_kmh,
        temp_c, humidity_pct, tilt_deg, g_force, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `tel-${params.orderId}-${nextTelSeq}`,
      params.orderId,
      nextTelSeq,
      Math.round(routeFrac * 100),
      curLat,
      curLng,
      Number((10.5 + (nextTelSeq % 4) * 1.4).toFixed(1)),
      meta.speedKmh,
      newTempC,
      43.0,
      tiltDeg,
      Number((1.01 + tiltDeg * 0.03).toFixed(2)),
      nowIso
    );
  });

  await recordAuditLog({
    userId: params.actor.id,
    action: `ORDER_STAGE_${nextStatus}`,
    resourceType: "order",
    resourceId: params.orderId,
    ipAddress: params.ipAddress,
    status: "success",
    detail: `${params.orderId} went from ${STATUS_LABEL[currentStatus].toLowerCase()} to ${STATUS_LABEL[nextStatus].toLowerCase()} at ${newTempC} °C`,
  });

  // Return hydrated view for actor (or full customer view if admin/owner)
  const updated = (await getOrderByIdForViewer(params.orderId, params.actor)).order!;
  await emitOrderUpdate(params.orderId, updated);
  return { order: updated };
}

export async function cancelOrderForUser(
  orderId: string,
  user: PublicUser,
  ipAddress: string
): Promise<{ order?: OrderRecord; error?: string; statusCode?: number }> {
  const db = await getDb();
  const row = await db.get(`SELECT * FROM orders WHERE id = ?`, orderId);
  if (!row) return { error: "There is no order with this number.", statusCode: 404 };
  if (user.role === "customer" && String(row.customer_id) !== user.id) {
    return { error: "Forbidden", statusCode: 403 };
  }
  const status = String(row.status) as OrderStatus;
  if (!["PLACED", "CONFIRMED", "PREPARING", "QUALITY_SEALED"].includes(status)) {
    return {
      error: "It is too late to cancel this order here. Ask support to help.",
      statusCode: 409,
    };
  }
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE orders SET status = 'CANCELLED', payment_status = 'refunded_void', estimated_minutes_left = 0, updated_at = ? WHERE id = ?`,
    nowIso,
    orderId
  );

  await recordAuditLog({
    userId: user.id,
    action: "ORDER_CANCELLED",
    resourceType: "order",
    resourceId: orderId,
    ipAddress,
    status: "success",
    detail: `Cancelled ${orderId}. Nothing was charged.`,
  });

  const updated = (await getOrderByIdForViewer(orderId, user)).order!;
  await emitOrderUpdate(orderId, updated);
  return { order: updated };
}

export async function rateOrderForCustomer(
  orderId: string,
  user: PublicUser,
  rating: number,
  comment: string
): Promise<{ order?: OrderRecord; error?: string; statusCode?: number }> {
  const db = await getDb();
  const row = await db.get(`SELECT * FROM orders WHERE id = ?`, orderId);
  if (!row) return { error: "There is no order with this number.", statusCode: 404 };
  if (String(row.customer_id) !== user.id && user.role !== "admin") {
    return { error: "Forbidden", statusCode: 403 };
  }
  if (String(row.status) !== "DELIVERED") {
    return { error: "You can review an order once it is delivered.", statusCode: 422 };
  }
  await db.run(
    `UPDATE orders SET rating = ?, review_comment = ?, updated_at = ? WHERE id = ?`,
    rating,
    comment,
    new Date().toISOString(),
    orderId
  );
  const updated = (await getOrderByIdForViewer(orderId, user)).order!;
  await emitOrderUpdate(orderId, updated);
  return { order: updated };
}

// ---------------- CHAT & HUMAN SUPPORT QUERIES ----------------

export function mapChatMessageRow(row: Record<string, unknown>): ChatMessageRecord {
  return {
    id: String(row.id),
    threadId: String(row.thread_id),
    senderType: String(row.sender_type) as ChatMessageRecord["senderType"],
    senderId: row.sender_id ? String(row.sender_id) : null,
    senderName: String(row.sender_name),
    content: String(row.content),
    attachments: parseJson<ChatAttachment[]>(row.attachments_json, []),
    isInternalNote: Boolean(row.is_internal_note),
    createdAt: String(row.created_at),
  };
}

export async function listChatThreadsForViewer(viewer: PublicUser): Promise<ChatThreadRecord[]> {
  const db = await getDb();
  const isStaff =
    !viewer.isSandbox &&
    (viewer.role === "support_agent" || viewer.role === "admin");
  const sql = isStaff
    ? `SELECT t.*, c.name AS customer_name, c.email AS customer_email, a.name AS assigned_agent_name
       FROM chat_threads t
       JOIN users c ON c.id = t.customer_id
       LEFT JOIN users a ON a.id = t.assigned_agent_id
       WHERE c.is_sandbox = 0
       ORDER BY t.updated_at DESC`
    : `SELECT t.*, c.name AS customer_name, c.email AS customer_email, a.name AS assigned_agent_name
       FROM chat_threads t
       JOIN users c ON c.id = t.customer_id
       LEFT JOIN users a ON a.id = t.assigned_agent_id
       WHERE t.customer_id = ?
       ORDER BY t.updated_at DESC`;

  const rows = isStaff ? await db.all(sql) : await db.all(sql, viewer.id);

  return Promise.all(
    rows.map(async (r) => {
      const threadId = String(r.id);
      const msgSql = isStaff
        ? `SELECT * FROM chat_messages WHERE thread_id = ? ORDER BY created_at ASC`
        : `SELECT * FROM chat_messages WHERE thread_id = ? AND is_internal_note = 0 ORDER BY created_at ASC`;
      const messages = (await db.all(msgSql, threadId)).map(mapChatMessageRow);
      return {
        id: threadId,
        customerId: String(r.customer_id),
        customerName: String(r.customer_name),
        customerEmail: String(r.customer_email),
        orderId: r.order_id ? String(r.order_id) : null,
        channel: String(r.channel) as ChatChannel,
        status: String(r.status) as ChatThreadRecord["status"],
        priority: String(r.priority) as ChatThreadRecord["priority"],
        assignedAgentId: r.assigned_agent_id ? String(r.assigned_agent_id) : null,
        assignedAgentName: r.assigned_agent_name ? String(r.assigned_agent_name) : null,
        subject: String(r.subject),
        handoffSummary: r.handoff_summary ? String(r.handoff_summary) : null,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
        messages,
      };
    })
  );
}

export async function getChatThreadById(
  threadId: string,
  viewer: PublicUser
): Promise<{ thread: ChatThreadRecord | null; forbidden: boolean }> {
  const db = await getDb();
  const isStaff =
    !viewer.isSandbox &&
    (viewer.role === "support_agent" || viewer.role === "admin");
  const row = await db.get(
    `SELECT t.*, c.name AS customer_name, c.email AS customer_email, a.name AS assigned_agent_name
       FROM chat_threads t
       JOIN users c ON c.id = t.customer_id
       LEFT JOIN users a ON a.id = t.assigned_agent_id
       WHERE t.id = ?`,
    threadId
  );
  if (!row) return { thread: null, forbidden: false };
  if (!isStaff && String(row.customer_id) !== viewer.id) {
    return { thread: null, forbidden: true };
  }

  const msgSql = isStaff
    ? `SELECT * FROM chat_messages WHERE thread_id = ? ORDER BY created_at ASC`
    : `SELECT * FROM chat_messages WHERE thread_id = ? AND is_internal_note = 0 ORDER BY created_at ASC`;
  const messages = (await db.all(msgSql, threadId)).map(mapChatMessageRow);

  return {
    forbidden: false,
    thread: {
      id: String(row.id),
      customerId: String(row.customer_id),
      customerName: String(row.customer_name),
      customerEmail: String(row.customer_email),
      orderId: row.order_id ? String(row.order_id) : null,
      channel: String(row.channel) as ChatChannel,
      status: String(row.status) as ChatThreadRecord["status"],
      priority: String(row.priority) as ChatThreadRecord["priority"],
      assignedAgentId: row.assigned_agent_id ? String(row.assigned_agent_id) : null,
      assignedAgentName: row.assigned_agent_name ? String(row.assigned_agent_name) : null,
      subject: String(row.subject),
      handoffSummary: row.handoff_summary ? String(row.handoff_summary) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      messages,
    },
  };
}

export async function appendChatMessage(params: {
  threadId: string;
  senderType: ChatMessageRecord["senderType"];
  senderId: string | null;
  senderName: string;
  content: string;
  attachments?: ChatAttachment[];
  isInternalNote?: boolean;
}): Promise<ChatMessageRecord> {
  const db = await getDb();
  const id = `msg-${crypto.randomUUID().slice(0, 10)}`;
  const nowIso = new Date().toISOString();
  const attachments = params.attachments || [];
  const isInternal = params.isInternalNote ? 1 : 0;

  await db.run(
    `INSERT INTO chat_messages (
      id, thread_id, sender_type, sender_id, sender_name, content,
      attachments_json, is_internal_note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    params.threadId,
    params.senderType,
    params.senderId,
    params.senderName,
    params.content,
    JSON.stringify(attachments),
    isInternal,
    nowIso
  );

  await db.run(
    `UPDATE chat_threads SET updated_at = ? WHERE id = ?`,
    nowIso,
    params.threadId
  );

  const msg: ChatMessageRecord = {
    id,
    threadId: params.threadId,
    senderType: params.senderType,
    senderId: params.senderId,
    senderName: params.senderName,
    content: params.content,
    attachments,
    isInternalNote: Boolean(isInternal),
    createdAt: nowIso,
  };
  return msg;
}

export async function listAuditLogsForViewer(viewer: PublicUser): Promise<AuditLogRecord[]> {
  const db = await getDb();
  const rows =
    viewer.role === "admin"
      ? await db.all(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 80`)
      : await db.all(
          `SELECT * FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
          viewer.id
        );

  return rows.map((r) => ({
    id: String(r.id),
    userId: r.user_id ? String(r.user_id) : null,
    action: String(r.action),
    resourceType: String(r.resource_type),
    resourceId: r.resource_id ? String(r.resource_id) : null,
    ipAddress: r.ip_address ? String(r.ip_address) : null,
    status: String(r.status),
    detail: r.detail ? String(r.detail) : null,
    createdAt: String(r.created_at),
  }));
}
