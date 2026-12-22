import { z } from "zod";
import { getClientIp, requireAuth } from "@/lib/auth";
import { forecastOrder } from "@/lib/ml/snapshot";
import {
  cancelOrderForUser,
  getOrderByIdForViewer,
  rateOrderForCustomer,
} from "@/lib/queries";
import { sanitizeText } from "@/lib/security";

const RateSchema = z.object({
  rating: z.number().int().min(1).max(5),
  reviewComment: z.string().max(400).default(""),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const { order, forbidden } = await getOrderByIdForViewer(id, auth.user);
  if (forbidden) {
    return Response.json({ error: "This order belongs to someone else." }, { status: 403 });
  }
  if (!order) {
    return Response.json({ error: "There is no order with this number." }, { status: 404 });
  }
  return Response.json({ order, forecast: await forecastOrder(order) });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ["customer", "admin"]);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = RateSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Pick a score from 1 to 5." }, { status: 422 });
  }

  const { id } = await context.params;
  const res = await rateOrderForCustomer(
    id,
    auth.user,
    parsed.data.rating,
    sanitizeText(parsed.data.reviewComment, 400)
  );
  if (res.error) {
    return Response.json({ error: res.error }, { status: res.statusCode || 400 });
  }
  return Response.json({ order: res.order });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ["customer", "admin"]);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const res = await cancelOrderForUser(id, auth.user, getClientIp(request));
  if (res.error) {
    return Response.json({ error: res.error }, { status: res.statusCode || 400 });
  }
  return Response.json({ order: res.order });
}
