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
        SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders,
        SUM(CASE WHEN ABS(current_temp_c - target_temp_c) <= 4.5 THEN 1 ELSE 0 END) AS in_band_orders
       FROM orders`
    ),
    db.get(`SELECT COUNT(*) AS count FROM order_evidence_events`),
  ]);

  const totalOrders = Number(orderStats?.total_orders ?? 0);
  const inBandOrders = Number(orderStats?.in_band_orders ?? 0);
  const thermalStabilityPct =
    totalOrders > 0 ? Number(((inBandOrders / totalOrders) * 100).toFixed(1)) : 100;

  return Response.json({
    restaurants,
    menuItems,
    telemetrySummary: {
      activeKitchens: restaurants.length,
      totalOrders,
      activeDeliveries: Number(orderStats?.active_orders ?? 0),
      deliveredVerified: Number(orderStats?.delivered_orders ?? 0),
      verifiedEvidenceNodes: Number(evCount?.count ?? 0),
      thermalStabilityPct,
    },
  });
}
