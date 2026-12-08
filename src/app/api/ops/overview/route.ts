import { requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  listAuditLogsForViewer,
  listChatThreadsForViewer,
  listOrdersForViewer,
  listRestaurants,
} from "@/lib/queries";

export async function GET(request: Request) {
  const auth = await requireAuth(request, [
    "merchant",
    "courier",
    "support_agent",
    "admin",
  ]);
  if (!auth.ok) return auth.response;

  const orders = listOrdersForViewer(auth.user);
  const restaurants = listRestaurants();
  const threads = listChatThreadsForViewer(auth.user);
  const auditLogs = listAuditLogsForViewer(auth.user);

  const db = getDb();
  const revRow = auth.user.isSandbox
    ? {
        gross_cents: orders
          .filter((o) => o.status !== "CANCELLED")
          .reduce((s, o) => s + o.totalCents, 0),
        total_orders: orders.length,
      }
    : db
        .prepare(
          `SELECT
            SUM(CASE WHEN status != 'CANCELLED' THEN total_cents ELSE 0 END) AS gross_cents,
            COUNT(*) AS total_orders
           FROM orders WHERE is_sandbox = 0`
        )
        .get();

  const districtStats = restaurants.map((r) => {
    const restOrders = orders.filter((o) => o.restaurantId === r.id);
    const avgTempDelta =
      restOrders.length > 0
        ? restOrders.reduce(
            (sum, o) => sum + Math.abs(o.currentTempC - o.targetTempC),
            0
          ) / restOrders.length
        : 0.3;
    return {
      restaurantId: r.id,
      name: r.name,
      district: r.district,
      lat: r.kitchenLat,
      lng: r.kitchenLng,
      accentColor: r.accentColor,
      orderCount: restOrders.length,
      activeCount: restOrders.filter(
        (o) => !["DELIVERED", "CANCELLED"].includes(o.status)
      ).length,
      avgTempDeltaC: Number(avgTempDelta.toFixed(2)),
    };
  });

  return Response.json({
    role: auth.user.role,
    kpis: {
      totalOrders: Number(revRow?.total_orders ?? orders.length),
      grossRevenueCents: Number(revRow?.gross_cents ?? 0),
      activeOrders: orders.filter(
        (o) => !["DELIVERED", "CANCELLED"].includes(o.status)
      ).length,
      openHumanTickets: threads.filter(
        (t) => t.channel === "human" && t.status !== "resolved"
      ).length,
      chainVerifiedPct:
        orders.length > 0
          ? Math.round(
              (orders.filter((o) => o.chainVerified).length / orders.length) * 100
            )
          : 100,
    },
    orders,
    districtStats,
    threads: threads.filter((t) => t.channel === "human"),
    auditLogs,
  });
}
