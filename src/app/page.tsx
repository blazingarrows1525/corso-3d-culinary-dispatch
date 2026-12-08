import { getDb } from "@/lib/db";
import { listMenuItems, listRestaurants } from "@/lib/queries";
import { LandingClient } from "@/components/landing/LandingClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [restaurants, featuredDishes, db] = await Promise.all([
    listRestaurants(),
    listMenuItems({ featuredOnly: true }),
    getDb(),
  ]);

  const [stats, evCount] = await Promise.all([
    db.get(
      `SELECT
        COUNT(*) AS total_orders,
        SUM(CASE WHEN status NOT IN ('DELIVERED', 'CANCELLED') THEN 1 ELSE 0 END) AS active_orders,
        SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders
       FROM orders`
    ),
    db.get(`SELECT COUNT(*) AS count FROM order_evidence_events`),
  ]);

  return (
    <LandingClient
      restaurants={restaurants}
      featuredDishes={featuredDishes}
      telemetrySummary={{
        activeKitchens: restaurants.length,
        totalOrders: Number(stats?.total_orders ?? 0),
        activeDeliveries: Number(stats?.active_orders ?? 0),
        deliveredVerified: Number(stats?.delivered_orders ?? 0),
        verifiedEvidenceNodes: Number(evCount?.count ?? 0),
      }}
    />
  );
}
