import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { listMenuItems, listRestaurants } from "@/lib/queries";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const search = searchParams.get("q") || undefined;
  const tag = searchParams.get("tag") || undefined;
  const model3dType = searchParams.get("model3dType") || undefined;

  const restaurants = await listRestaurants();
  const menuItems = await listMenuItems({ search, tag, model3dType });

  const db = await getDb();
  const [orderStats, evCount] = await Promise.all([
    db.get(
      `SELECT
        COUNT(*) AS total_orders,
        SUM(CASE WHEN status NOT IN ('DELIVERED', 'CANCELLED') THEN 1 ELSE 0 END) AS active_orders,
        SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders
       FROM orders`
    ),
    db.get(`SELECT COUNT(*) AS count FROM order_evidence_events`),
  ]);

  return Response.json({
    restaurants,
    menuItems,
    telemetrySummary: {
      activeKitchens: restaurants.length,
      totalOrders: Number(orderStats?.total_orders ?? 0),
      activeDeliveries: Number(orderStats?.active_orders ?? 0),
      deliveredVerified: Number(orderStats?.delivered_orders ?? 0),
      verifiedEvidenceNodes: Number(evCount?.count ?? 0),
      thermalStabilityPct: 99.4,
    },
  });
}
