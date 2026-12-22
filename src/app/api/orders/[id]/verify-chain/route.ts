import { requireAuth } from "@/lib/auth";
import { getOrderByIdForViewer } from "@/lib/queries";
import { checkEvidenceChain } from "@/lib/security";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const { order, forbidden } = await getOrderByIdForViewer(id, auth.user);
  if (forbidden) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  if (!order) {
    return Response.json({ error: "Order not found" }, { status: 404 });
  }

  const steps = [...order.evidenceEvents].sort((a, b) => a.seq - b.seq);
  const checks = checkEvidenceChain(steps);
  const nodeChecks = steps.map(({ seq, stage, eventHash, prevHash }, i) => ({
    seq,
    stage,
    eventHash,
    prevHash,
    verified: checks[i],
  }));

  return Response.json({
    orderId: order.id,
    chainValid: checks.length > 0 && checks.every(Boolean),
    nodeCount: nodeChecks.length,
    verifiedAt: new Date().toISOString(),
    nodeChecks,
  });
}
