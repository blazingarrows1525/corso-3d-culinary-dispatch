import { z } from "zod";
import { checkSharedRateLimit, getClientIp } from "@/lib/auth";
import { calculateDiscountCents, getPromoByCode } from "@/lib/queries";

const ValidateSchema = z.object({
  code: z.string().min(2).max(32),
  subtotalCents: z.number().int().min(0).max(10_000_000),
  deliveryFeeCents: z.number().int().min(0).max(100_000).default(299),
});

export async function POST(request: Request) {
  // Stop promo-code enumeration: 20 checks per client per 10 minutes.
  const rl = await checkSharedRateLimit(`promo:${getClientIp(request)}`, 20, 10 * 60_000);
  if (!rl.allowed) {
    return Response.json(
      { valid: false, error: "Too many codes tried. Wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = ValidateSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid promo request" }, { status: 422 });
  }

  const promo = await getPromoByCode(parsed.data.code);
  if (!promo) {
    return Response.json({ valid: false, error: "That code does not exist or has run out." }, { status: 404 });
  }
  if (parsed.data.subtotalCents < promo.minSubtotalCents) {
    return Response.json(
      {
        valid: false,
        error: `${promo.code} needs an order of at least $${(promo.minSubtotalCents / 100).toFixed(2)}.`,
      },
      { status: 422 }
    );
  }

  const res = await calculateDiscountCents(
    promo.code,
    parsed.data.subtotalCents,
    parsed.data.deliveryFeeCents
  );
  return Response.json({
    valid: true,
    code: res.promoCode,
    discountCents: res.discountCents,
    description: res.description,
  });
}
