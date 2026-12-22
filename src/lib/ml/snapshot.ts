import { getCityNow } from "@/lib/city/weather";
import { getDb } from "@/lib/db";
import { getCachedSsr } from "@/lib/ssr-cache";
import {
  TYPICAL_SPEED_KMH,
  deriveKinematicFeaturesFromTelemetry,
  getMlRegistryReport,
  runMlInference,
  type MlInferenceResult,
} from "./engine";

function straightLineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

const newYorkClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  hourCycle: "h23",
  weekday: "short",
});

interface ScorableOrder {
  createdAt: string;
  targetTempC: number;
  thermalVaultFeeCents: number;
  restaurantDistrict: string;
  kitchenLat: number;
  kitchenLng: number;
  deliveryLat: number;
  deliveryLng: number;
  telemetryPoints: Array<{ speedKmh: number; tiltDeg: number; gForce: number; recordedAt: string }>;
}

/** The forecast for one order, from where it is going and what its box has sent so far. */
export async function forecastOrder(o: ScorableOrder): Promise<MlInferenceResult & { distanceKm: number }> {
  const { tempC } = await getCityNow();
  const speeds = o.telemetryPoints.map((p) => p.speedKmh).filter((s) => s > 0);
  const clock = newYorkClock.formatToParts(new Date(o.createdAt));
  const part = (type: string) => clock.find((p) => p.type === type)?.value ?? "";
  const distanceKm = Math.max(0.05, straightLineKm(o.kitchenLat, o.kitchenLng, o.deliveryLat, o.deliveryLng));
  return {
    distanceKm,
    ...runMlInference({
      targetTempC: o.targetTempC,
      distanceKm,
      courierSpeedKmh: speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : TYPICAL_SPEED_KMH,
      ambientTempC: tempC,
      thermalVaultUpgrade: o.thermalVaultFeeCents >= 199,
      prepWaitMin: 7,
      district: o.restaurantDistrict,
      hourOfDay: Number(part("hour")),
      weekend: part("weekday").startsWith("S"),
      ...deriveKinematicFeaturesFromTelemetry(o.telemetryPoints),
    }),
  };
}

/** The sample orders that ship with the demo. Visitors' own orders never appear on a public page. */
const SAMPLE_ORDERS = ["ORD-2026-9041", "ORD-2026-9038", "ORD-2026-8994"];

async function computeMlGatesSnapshot() {
  const db = await getDb();
  const marks = SAMPLE_ORDERS.map(() => "?").join(", ");
  const [orders, points] = await Promise.all([
    db.all(
      `SELECT o.id, o.status, o.created_at, o.target_temp_c, o.current_temp_c, o.thermal_vault_fee_cents,
              o.delivery_lat, o.delivery_lng, r.name AS restaurant_name, r.district, r.kitchen_lat, r.kitchen_lng
       FROM orders o JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id IN (${marks}) ORDER BY o.created_at DESC`,
      ...SAMPLE_ORDERS
    ),
    db.all(
      `SELECT order_id, speed_kmh, tilt_deg, g_force, recorded_at
       FROM order_telemetry_points WHERE order_id IN (${marks}) ORDER BY order_id, seq`,
      ...SAMPLE_ORDERS
    ),
  ]);

  return {
    ...getMlRegistryReport(),
    liveOrderScores: await Promise.all(orders.map(async (o) => ({
      orderId: String(o.id),
      restaurantName: String(o.restaurant_name),
      status: String(o.status),
      targetTempC: Number(o.target_temp_c),
      observedTempC: Number(o.current_temp_c),
      ...(await forecastOrder({
        createdAt: String(o.created_at),
        targetTempC: Number(o.target_temp_c),
        thermalVaultFeeCents: Number(o.thermal_vault_fee_cents),
        restaurantDistrict: String(o.district),
        kitchenLat: Number(o.kitchen_lat),
        kitchenLng: Number(o.kitchen_lng),
        deliveryLat: Number(o.delivery_lat),
        deliveryLng: Number(o.delivery_lng),
        telemetryPoints: points
          .filter((p) => p.order_id === o.id)
          .map((p) => ({
            speedKmh: Number(p.speed_kmh),
            tiltDeg: Number(p.tilt_deg),
            gForce: Number(p.g_force),
            recordedAt: String(p.recorded_at),
          })),
      })),
    }))),
  };
}

export async function getMlGatesSnapshot() {
  return getCachedSsr("ml-gates:snapshot:v2", 60_000, computeMlGatesSnapshot);
}
