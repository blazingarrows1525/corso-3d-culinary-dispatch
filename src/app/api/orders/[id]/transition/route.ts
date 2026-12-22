import { z } from "zod";
import { checkSharedRateLimit, getClientIp, requireAuth } from "@/lib/auth";
import { advanceOrderStage } from "@/lib/queries";
import { sanitizeText } from "@/lib/security";
import type { OrderStatus } from "@/lib/types";

const TransitionSchema = z.object({
  targetStage: z
    .enum([
      "CONFIRMED",
      "PREPARING",
      "QUALITY_SEALED",
      "PICKED_UP",
      "IN_TRANSIT",
      "ARRIVING",
      "DELIVERED",
    ])
    .optional(),
  otpInput: z.string().max(8).optional(),
  courierNote: z.string().max(300).optional(),
});

const MERCHANT_STAGES: OrderStatus[] = ["CONFIRMED", "PREPARING", "QUALITY_SEALED"];
const COURIER_STAGES: OrderStatus[] = ["PICKED_UP", "IN_TRANSIT", "ARRIVING", "DELIVERED"];

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ["merchant", "courier", "admin"]);
  if (!auth.ok) return auth.response;

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const parsed = TransitionSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid transition payload" }, { status: 422 });
  }

  if (parsed.data.targetStage) {
    if (auth.user.role === "merchant" && !MERCHANT_STAGES.includes(parsed.data.targetStage)) {
      return Response.json(
        { error: "Kitchens can accept, cook and seal an order. The rider does the rest." },
        { status: 403 }
      );
    }
    if (auth.user.role === "courier" && !COURIER_STAGES.includes(parsed.data.targetStage)) {
      return Response.json(
        { error: "Riders can pick up, ride and hand over. The kitchen does the rest." },
        { status: 403 }
      );
    }
  }

  const { id } = await context.params;
  if (parsed.data.targetStage === "DELIVERED" || parsed.data.otpInput) {
    const otpRl = await checkSharedRateLimit(`otp:${id}:${auth.user.id}`, 15, 5 * 60_000);
    if (!otpRl.allowed) {
      return Response.json(
        { error: "Too many wrong codes. Wait a while, then try again." },
        { status: 429, headers: { "Retry-After": String(otpRl.retryAfterSec) } }
      );
    }
  }
  const res = await advanceOrderStage({
    orderId: id,
    actor: auth.user,
    targetStage: parsed.data.targetStage,
    otpInput: parsed.data.otpInput,
    courierNote: parsed.data.courierNote
      ? sanitizeText(parsed.data.courierNote, 300)
      : undefined,
    ipAddress: getClientIp(request),
  });

  if (res.error) {
    return Response.json({ error: res.error }, { status: res.statusCode || 400 });
  }
  return Response.json({ order: res.order });
}
