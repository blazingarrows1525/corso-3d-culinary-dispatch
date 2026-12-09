import { getDb } from "@/lib/db";
import { getCachedSsr } from "@/lib/ssr-cache";
import {
  deriveKinematicFeaturesFromTelemetry,
  getMlRegistryReport,
  runMlInference,
} from "./engine";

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

async function computeMlGatesSnapshot() {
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

  const orderIds = orderRows.map((r) => String(r.id));
  const telByOrder = new Map<string, Array<Record<string, unknown>>>();

  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => "?").join(", ");
    const allTelRows = await db.all(
      `SELECT order_id, speed_kmh, temp_c, tilt_deg, g_force, recorded_at
       FROM order_telemetry_points
       WHERE order_id IN (${placeholders})
       ORDER BY order_id ASC, seq ASC`,
      ...orderIds
    );
    for (const row of allTelRows) {
      const oid = String(row.order_id);
      const list = telByOrder.get(oid);
      if (list) list.push(row);
      else telByOrder.set(oid, [row]);
    }
  }

  const liveOrderScores = orderRows.map((row) => {
    const orderId = String(row.id);
    const telRows = telByOrder.get(orderId) || [];

    const speeds = telRows
      .map((t) => Number(t.speed_kmh))
      .filter((s) => Number.isFinite(s) && s > 0);
    const avgSpeed =
      speeds.length > 0
        ? speeds.reduce((sum, s) => sum + s, 0) / speeds.length
        : 24.5;

    const rawDist = haversineKm(
      Number(row.kitchen_lat),
      Number(row.kitchen_lng),
      Number(row.delivery_lat),
      Number(row.delivery_lng)
    );
    const distanceKm = Math.max(0.8, rawDist);
    const districtName = String(row.district);
    const targetTempC = Number(row.target_temp_c);
    const thermalVaultUpgrade = Number(row.thermal_vault_fee_cents) >= 199;

    const kinematics = deriveKinematicFeaturesFromTelemetry(
      telRows.map((t) => ({
        tempC: Number(t.temp_c),
        tiltDeg: Number(t.tilt_deg),
        gForce: Number(t.g_force),
        recordedAt: String(t.recorded_at),
      })),
      {
        targetTempC,
        distanceKm,
        courierSpeedKmh: avgSpeed,
        ambientTempC: 18.0,
        thermalVaultUpgrade,
        prepWaitMin: 7.0,
      }
    );

    const inference = runMlInference({
      targetTempC,
      distanceKm,
      courierSpeedKmh: avgSpeed,
      ambientTempC: 18.0,
      thermalVaultUpgrade,
      prepWaitMin: 7.0,
      maxTiltDeg: kinematics.maxTiltDeg,
      gForcePeak: kinematics.gForcePeak,
      tiltJerkDegS: kinematics.tiltJerkDegS,
      sustainedTiltSec: kinematics.sustainedTiltSec,
      thermalSlopeCMin: kinematics.thermalSlopeCMin,
      district: districtName,
    });

    return {
      orderId,
      restaurantName: String(row.restaurant_name),
      district: districtName,
      status: String(row.status),
      targetTempC,
      observedTempC: Number(row.current_temp_c),
      distanceKm,
      ...inference,
    };
  });

  return {
    ...report,
    liveOrderScores,
  };
}

export async function getMlGatesSnapshot() {
  return getCachedSsr("ml-gates:snapshot", 60_000, computeMlGatesSnapshot);
}
