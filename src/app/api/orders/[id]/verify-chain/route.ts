import { requireAuth } from "@/lib/auth";
import { getOrderByIdForViewer } from "@/lib/queries";
import { computeEvidenceHash, verifyEvidenceChain } from "@/lib/security";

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

  const chainValid = verifyEvidenceChain(order.evidenceEvents);
  let prev = "GENESIS_00000000000000000000000000000000";
  const nodeChecks = order.evidenceEvents.map((ev) => {
    const recomputed = computeEvidenceHash({
      orderId: ev.orderId,
      seq: ev.seq,
      stage: ev.stage,
      title: ev.title,
      actorRole: ev.actorRole,
      tempC: ev.tempC,
      tiltDeg: ev.tiltDeg,
      sealStatus: ev.sealStatus,
      evidenceType: ev.evidenceType,
      createdAt: ev.createdAt,
      prevHash: ev.prevHash,
    });
    const ok = ev.prevHash === prev && ev.eventHash === recomputed;
    prev = ev.eventHash;
    return {
      seq: ev.seq,
      stage: ev.stage,
      eventHash: ev.eventHash,
      prevHash: ev.prevHash,
      verified: ok,
    };
  });

  return Response.json({
    orderId: order.id,
    chainValid,
    nodeCount: nodeChecks.length,
    verifiedAt: new Date().toISOString(),
    nodeChecks,
  });
}
