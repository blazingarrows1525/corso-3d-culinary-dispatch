import { z } from "zod";
import { getClientIp, requireAuth } from "@/lib/auth";
import { advanceOrderStage, getOrderByIdForViewer } from "@/lib/queries";
import { sanitizeText } from "@/lib/security";

const SimSchema = z.object({
  otpInput: z.string().max(8).optional(),
  courierNote: z.string().max(300).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const check = await getOrderByIdForViewer(id, auth.user);
  if (check.forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!check.order) {
    return Response.json({ error: "Order not found" }, { status: 404 });
  }

  const isAuthorizedAdmin = auth.user.role === "admin";
  const isAuthorizedSandbox =
    Boolean(check.order.isSandbox) &&
    Boolean(auth.user.isSandbox) &&
    Boolean(auth.user.sandboxId) &&
    check.order.sandboxId === auth.user.sandboxId;

  if (!isAuthorizedAdmin && !isAuthorizedSandbox) {
    return Response.json(
      { error: "Simulation step is restricted to admin operators or sandbox demo sessions." },
      { status: 403 }
    );
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const parsed = SimSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid simulation payload" }, { status: 422 });
  }

  const res = await advanceOrderStage({
    orderId: id,
    actor: auth.user,
    otpInput: parsed.data.otpInput,
    courierNote: parsed.data.courierNote
      ? sanitizeText(parsed.data.courierNote, 300)
      : undefined,
    actorLabelOverride: "CORSO Autonomous Dispatch Twin",
    ipAddress: getClientIp(request),
    isSandboxSimulation: isAuthorizedSandbox,
  });

  if (res.error) {
    return Response.json({ error: res.error }, { status: res.statusCode || 400 });
  }
  return Response.json({ order: res.order });
}
