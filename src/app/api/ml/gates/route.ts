import { z } from "zod";
import { getDb } from "@/lib/db";
import { getMlRegistryReport, runMlInference } from "@/lib/ml/engine";

const StressTestSchema = z.object({
  targetTempC: z.number().min(-10).max(110),
  distanceKm: z.number().min(0.1).max(25),
  courierSpeedKmh: z.number().min(1).max(90),
  ambientTempC: z.number().min(-15).max(50),
  thermalVaultUpgrade: z.boolean(),
  prepWaitMin: z.number().min(0).max(45),
  maxTiltDeg: z.number().min(0).max(45),
  gForcePeak: z.number().min(0.5).max(5),
  district: z.enum(["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich"]),
});

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Number((2 * R * Math.asin(Math.sqrt(a))).toFixed(2));
}

export async function GET() {
  const report = getMlRegistryReport();
  const db = await getDb();

  const orderRows = await db.all(
    `SELECT o.id, o.status, o.target_temp_c, o.current_temp_c, o.thermal_vault_fee_cents,
            o.delivery_lat, o.delivery_lng, r.name AS restaurant_name, r.district,
            r.kitchen_lat, r.kitchen_lng
     FROM orders o
     JOIN restaurants r ON r.id = o.restaurant_id
     ORDER BY o.created_at DESC
     LIMIT 10`
  );

  const liveOrderScores = await Promise.all(
    orderRows.map(async (row) => {
      const orderId = String(row.id);
      const telStats = await db.get(
        `SELECT MAX(tilt_deg) AS max_tilt, MAX(g_force) AS max_g, AVG(NULLIF(speed_kmh, 0)) AS avg_speed
         FROM order_telemetry_points WHERE order_id = ?`,
        orderId
      );

    const rawDist = haversineKm(
      Number(row.kitchen_lat),
      Number(row.kitchen_lng),
      Number(row.delivery_lat),
      Number(row.delivery_lng)
    );
    const distanceKm = Math.max(0.8, rawDist);
    const districtName =
      (["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich"].find((d) =>
        String(row.district).includes(d)
      ) as "Flatiron" | "SoHo" | "Tribeca" | "Chelsea" | "Greenwich") || "SoHo";

    const inference = runMlInference({
      targetTempC: Number(row.target_temp_c),
      distanceKm,
      courierSpeedKmh: Number(telStats?.avg_speed ?? 24.5) || 24.5,
      ambientTempC: 18.0,
      thermalVaultUpgrade: Number(row.thermal_vault_fee_cents) >= 199,
      prepWaitMin: 7.0,
      maxTiltDeg: Number(telStats?.max_tilt ?? 1.2) || 1.2,
      gForcePeak: Number(telStats?.max_g ?? 1.05) || 1.05,
      district: districtName,
    });

    return {
      orderId,
      restaurantName: String(row.restaurant_name),
      district: districtName,
      status: String(row.status),
      targetTempC: Number(row.target_temp_c),
      observedTempC: Number(row.current_temp_c),
      distanceKm,
      ...inference,
    };
  }));

  return Response.json({
    ...report,
    liveOrderScores,
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = StressTestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 422 }
    );
  }

  const inference = runMlInference(parsed.data);
  return Response.json({
    input: parsed.data,
    inference,
  });
}
