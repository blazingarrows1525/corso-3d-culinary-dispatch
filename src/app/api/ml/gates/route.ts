import { z } from "zod";
import { checkSharedRateLimit, getClientIp } from "@/lib/auth";
import { runMlInference } from "@/lib/ml/engine";
import { getMlGatesSnapshot } from "@/lib/ml/snapshot";

const RideSchema = z.object({
  targetTempC: z.number().min(-30).max(130),
  distanceKm: z.number().min(0.1).max(40),
  courierSpeedKmh: z.number().min(1).max(120),
  ambientTempC: z.number().min(-30).max(60),
  thermalVaultUpgrade: z.boolean(),
  prepWaitMin: z.number().min(0).max(60),
  maxTiltDeg: z.number().min(0).max(60),
  gForcePeak: z.number().min(0.4).max(6),
  tiltJerkDegS: z.number().min(0).max(40).optional(),
  sustainedTiltSec: z.number().min(0).max(180).optional(),
  carried: z.number().int().min(1).max(8).optional(),
  hourOfDay: z.number().int().min(0).max(23).optional(),
  weekend: z.boolean().optional(),
  promisedMin: z.number().min(10).max(120).optional(),
  district: z.string().min(2).max(64),
});

export async function GET() {
  const snapshot = await getMlGatesSnapshot();
  return Response.json(snapshot);
}

export async function POST(request: Request) {
  // Public, and called while people drag sliders. One answer costs about 20 microseconds.
  const rl = await checkSharedRateLimit(`ml-infer:${getClientIp(request)}`, 120, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "That was a lot of questions at once. Try again in a moment." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = RideSchema.safeParse(body);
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
