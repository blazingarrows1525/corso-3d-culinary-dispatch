import { z } from "zod";
import { getClientIp, requireAuth } from "@/lib/auth";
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
        { error: "Merchant kitchens can only advance prep and seal stages." },
        { status: 403 }
      );
    }
    if (auth.user.role === "courier" && !COURIER_STAGES.includes(parsed.data.targetStage)) {
      return Response.json(
        { error: "Couriers can only advance pickup, transit, arrival, and delivery stages." },
        { status: 403 }
      );
    }
  }

  const { id } = await context.params;
  const res = advanceOrderStage({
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
