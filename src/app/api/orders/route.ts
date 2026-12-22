import { z } from "zod";
import { checkSharedRateLimit, getClientIp, requireAuth } from "@/lib/auth";
import { createOrderFromCheckout, listOrdersForViewer } from "@/lib/queries";
import { luhnCheck, sanitizeText } from "@/lib/security";

const CheckoutSchema = z.object({
  restaurantId: z.string().min(2).max(64),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(2).max(64),
        quantity: z.number().int().min(1).max(20),
        modifierIds: z.array(z.string().max(64)).max(12).default([]),
        specialNotes: z.string().max(240).optional(),
      })
    )
    .min(1)
    .max(30),
  deliveryAddress: z.string().min(5).max(220),
  deliveryInstructions: z.string().max(300).optional(),
  dropZoneType: z.enum(["porch", "lobby", "hand_off", "smart_locker"]),
  deliveryLat: z.number().min(-90).max(90),
  deliveryLng: z.number().min(-180).max(180),
  tipCents: z.number().int().min(0).max(50000).default(0),
  thermalVaultUpgrade: z.boolean().default(true),
  promoCode: z.string().max(32).optional(),
  paymentMethod: z.enum(["card_tok", "wallet_pay", "cod"]),
  cardNumber: z.string().max(25).optional(),
  idempotencyKey: z.string().min(6).max(80).optional(),
});

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const orders = await listOrdersForViewer(auth.user);
  return Response.json({ orders });
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, ["customer", "admin"]);
  if (!auth.ok) return auth.response;

  const ip = getClientIp(request);
  const rl = await checkSharedRateLimit(`order-create:${auth.user.id}`, 12, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "That was a lot of orders at once. Try again in a minute." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = CheckoutSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Check the delivery address and card number, then try again.", issues: parsed.error.issues },
      { status: 422 }
    );
  }

  let paymentLast4: string | undefined;
  if (parsed.data.paymentMethod === "card_tok") {
    const rawDigits = (parsed.data.cardNumber || "").replace(/\D/g, "");
    if (rawDigits.length > 0) {
      if (!luhnCheck(rawDigits)) {
        return Response.json(
          { error: "That card number has a mistake in it." },
          { status: 422 }
        );
      }
      paymentLast4 = rawDigits.slice(-4);
    } else {
      paymentLast4 = "4242";
    }
  } else if (parsed.data.paymentMethod === "wallet_pay") {
    paymentLast4 = "9012";
  }

  const idemHeader = request.headers.get("Idempotency-Key") || undefined;
  try {
    const result = await createOrderFromCheckout(
      auth.user,
      {
        restaurantId: parsed.data.restaurantId,
        items: parsed.data.items.map((it) => ({
          ...it,
          specialNotes: it.specialNotes ? sanitizeText(it.specialNotes, 240) : undefined,
        })),
        deliveryAddress: sanitizeText(parsed.data.deliveryAddress, 220),
        deliveryInstructions: parsed.data.deliveryInstructions
          ? sanitizeText(parsed.data.deliveryInstructions, 300)
          : undefined,
        dropZoneType: parsed.data.dropZoneType,
        deliveryLat: parsed.data.deliveryLat,
        deliveryLng: parsed.data.deliveryLng,
        tipCents: parsed.data.tipCents,
        thermalVaultUpgrade: parsed.data.thermalVaultUpgrade,
        promoCode: parsed.data.promoCode ? sanitizeText(parsed.data.promoCode, 32) : undefined,
        paymentMethod: parsed.data.paymentMethod,
        paymentLast4,
        idempotencyKey: parsed.data.idempotencyKey || idemHeader,
      },
      ip
    );

    return Response.json(
      { order: result.order, deduplicated: result.deduplicated },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Order failed";
    if (msg === "RESTAURANT_NOT_FOUND") {
      return Response.json({ error: "This kitchen is not taking orders." }, { status: 404 });
    }
    if (msg.startsWith("MENU_ITEM_INVALID")) {
      return Response.json({ error: "Something in your bag is no longer on this menu." }, { status: 422 });
    }
    if (msg === "IDEMPOTENCY_CONFLICT") {
      return Response.json({ error: "This order was already placed." }, { status: 409 });
    }
    return Response.json({ error: "The order did not go through. Nothing was charged." }, { status: 500 });
  }
}
