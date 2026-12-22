import crypto from "node:crypto";
import { temperatureAfter } from "@/lib/thermal";
import custody from "./custody-model.json";
import ride from "./ride-model.json";

/**
 * What the site predicts about a delivery, and how:
 *
 *  - Ride time and the chance of running late come from a model trained on real food
 *    deliveries (`ml/train_ride_time.py`).
 *  - Temperature at the door is a cooling law, not a model: the ride-time range goes in, a
 *    temperature range comes out. It can never cross the outside temperature.
 *  - Rough handling is a detector trained on simulated sensor readings (`ml/train_custody.py`).
 */

interface Tree {
  feature: number[];
  threshold: number[];
  left: number[];
  right: number[];
  value: number[];
}

export interface MlTelemetryInput {
  targetTempC: number;
  /** Straight line, kitchen to door. */
  distanceKm: number;
  courierSpeedKmh: number;
  ambientTempC: number;
  thermalVaultUpgrade: boolean;
  prepWaitMin: number;
  maxTiltDeg: number;
  gForcePeak: number;
  district: string;
  tiltJerkDegS?: number;
  sustainedTiltSec?: number;
  /** Orders in the bag, this one included. */
  carried?: number;
  hourOfDay?: number;
  weekend?: boolean;
  promisedMin?: number;
}

export type GateStatus = "PASS" | "WARN" | "BLOCK";

export interface RuntimeGateCheck {
  id: string;
  name: string;
  status: GateStatus;
  detail: string;
}

export interface MlInferenceResult {
  /** Nine rides in ten fall between `low` and `high`. */
  rideMinutes: { low: number; mid: number; high: number };
  predictedArrivalTempC: number;
  predictedThermalDriftC: number;
  conformalLowerTempC: number;
  conformalUpperTempC: number;
  delayRiskProbability: number;
  anomalyScore: number;
  isCustodyAnomaly: boolean;
  districtInDistribution: boolean;
  artifactVerified: boolean;
  runtimeGates: RuntimeGateCheck[];
  overallGateDecision: GateStatus;
}

/** Where CORSO delivers. */
export const TRAINED_DISTRICTS: readonly string[] = ["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich"];

/** A rider at this speed is "typical", so their pace is 1. */
export const TYPICAL_SPEED_KMH = 24.5;
export const DEFAULT_PROMISE_MIN = 30;
/** Food waits in the box for about a third of the time a rider waits at the kitchen. */
const BOXED_SHARE_OF_WAIT = 0.35;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, digits: number) => Number(v.toFixed(digits));

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(",")}}`;
}

export const modelSha256 = (model: unknown) =>
  crypto.createHash("sha256").update(canonicalJson(model), "utf8").digest("hex");

let verified: boolean | undefined;
/** Both model files still hash to what training wrote. Checked once, since they ship inside the build. */
export function verifyModelArtifactIntegrity(): boolean {
  verified ??= [ride, custody].every((m) => modelSha256(m.model) === m.sha256);
  return verified;
}

function sumTrees(trees: Tree[], x: number[]): number {
  let total = 0;
  for (const t of trees) {
    let i = 0;
    while (t.feature[i] !== -1) i = x[t.feature[i]] <= t.threshold[i] ? t.left[i] : t.right[i];
    total += t.value[i];
  }
  return total;
}

/** Natural log of the ride in minutes. Order: distanceKm, carried, pace, hour, weekend. */
export const predictLogRide = (x: number[]) => sumTrees(ride.model.trees as Tree[], x);

export function predictLate(logRide: number, minutesLeft: number): number {
  const { logRide: a, logLeft: b, base } = ride.model.lateOdds;
  return 1 / (1 + Math.exp(-(a * logRide + b * Math.log(Math.max(0.5, minutesLeft)) + base)));
}

/** Above zero means the ride looks careless. Order: tilt, g, jerk, seconds held over. */
export function custodyScore(x: number[]): number {
  const m = custody.model;
  const scaled = x.map((v, i) => (v - m.center[i]) / m.scale[i]);
  // The forest was trained on 32-bit inputs, so compare at the same precision.
  const depth = sumTrees(m.trees as Tree[], scaled.map(Math.fround)) / m.trees.length;
  return 2 ** (-depth / m.normalDepth) + m.offset;
}

export function resolveDistrictIndex(district: string): { index: number; inDistribution: boolean } {
  const name = district.trim().toLowerCase();
  const index = TRAINED_DISTRICTS.findIndex((d) => name.includes(d.toLowerCase()));
  return { index, inDistribution: index !== -1 };
}

export function deriveKinematicFeaturesFromTelemetry(
  points: Array<{ tiltDeg: number; gForce: number; recordedAt: string }>
): { maxTiltDeg: number; gForcePeak: number; tiltJerkDegS: number; sustainedTiltSec: number } {
  if (points.length === 0) return { maxTiltDeg: 1.1, gForcePeak: 1.03, tiltJerkDegS: 0.45, sustainedTiltSec: 0.5 };
  let maxTiltDeg = 0;
  let gForcePeak = 1;
  let tiltJerkDegS = 0.4;
  let sustainedTiltSec = 0;
  points.forEach((p, i) => {
    maxTiltDeg = Math.max(maxTiltDeg, p.tiltDeg);
    gForcePeak = Math.max(gForcePeak, p.gForce);
    const prev = points[i - 1];
    const seconds = prev ? Math.max(1.5, Math.abs(Date.parse(p.recordedAt) - Date.parse(prev.recordedAt)) / 1000 || 30) : 4;
    if (prev) tiltJerkDegS = Math.max(tiltJerkDegS, Math.abs(p.tiltDeg - prev.tiltDeg) / Math.min(8, seconds));
    if (p.tiltDeg > 4) sustainedTiltSec += Math.min(20, seconds);
  });
  return {
    maxTiltDeg: round(maxTiltDeg, 2),
    gForcePeak: round(gForcePeak, 2),
    tiltJerkDegS: round(tiltJerkDegS, 3),
    sustainedTiltSec: round(sustainedTiltSec, 2),
  };
}

export function runMlInference(input: MlTelemetryInput): MlInferenceResult {
  const { limits, errorQuantiles } = ride.model;
  const carried = Math.round(clamp(input.carried ?? 1, limits.carried[0], limits.carried[1]));
  const logRide = predictLogRide([
    clamp(input.distanceKm, limits.distanceKm[0], limits.distanceKm[1]),
    carried,
    clamp(input.courierSpeedKmh / TYPICAL_SPEED_KMH, limits.pace[0], limits.pace[1]),
    input.hourOfDay ?? 19,
    input.weekend ? 1 : 0,
  ]);
  const [low, mid, high] = errorQuantiles[Math.min(carried, 4) - 1].map((e) => Math.exp(logRide + e));

  const arrival = (rideMin: number) =>
    temperatureAfter(
      input.targetTempC,
      input.ambientTempC,
      rideMin + input.prepWaitMin * BOXED_SHARE_OF_WAIT,
      input.thermalVaultUpgrade
    );
  const [quick, usual, slow] = [arrival(low), arrival(mid), arrival(high)];
  const drift = Math.abs(usual - input.targetTempC);
  const late = predictLate(logRide, (input.promisedMin ?? DEFAULT_PROMISE_MIN) - input.prepWaitMin);

  const tilt = input.maxTiltDeg;
  const g = input.gForcePeak;
  const score = custodyScore([
    tilt,
    g,
    input.tiltJerkDegS ?? 0.35 + Math.max(0, tilt - 2.2) * 0.62 + Math.max(0, g - 1.2) * 2.4,
    input.sustainedTiltSec ?? (tilt > 4 ? (tilt - 2.5) * 1.85 : tilt * 0.45),
  ]);

  const { inDistribution } = resolveDistrictIndex(input.district);
  const intact = verifyModelArtifactIntegrity();
  const plausible =
    [input.targetTempC, input.ambientTempC, input.prepWaitMin, tilt, g, late, score].every(Number.isFinite) &&
    input.distanceKm >= limits.distanceKm[0] &&
    input.distanceKm <= limits.distanceKm[1] &&
    input.courierSpeedKmh >= 1 &&
    input.courierSpeedKmh <= 85;

  const runtimeGates: RuntimeGateCheck[] = [
    {
      id: "RUNTIME_OOD_AND_INTEGRITY_CONTRACT",
      name: "Inside what we know",
      status: inDistribution && plausible && intact ? "PASS" : "BLOCK",
      detail: !intact
        ? "The model file has changed since it was trained."
        : !inDistribution
          ? `${input.district} is outside the area we deliver to.`
          : !plausible
            ? `We only have evidence for rides of ${limits.distanceKm[1]} km or less at a believable speed.`
            : "The area and distance are both covered by the data.",
    },
    {
      id: "THERMAL_EXCURSION_CQR_GATE",
      name: "Temperature at the door",
      status: drift <= 4 ? "PASS" : drift <= 8 ? "WARN" : "BLOCK",
      detail: `${usual.toFixed(1)} °C most likely, ${Math.min(quick, slow).toFixed(1)} to ${Math.max(quick, slow).toFixed(1)} °C for nine rides in ten.`,
    },
    {
      id: "CALIBRATED_SLA_RISK_GATE",
      name: "On time",
      status: late < 0.35 ? "PASS" : late < 0.65 ? "WARN" : "BLOCK",
      detail: `${Math.round(late * 100)} in 100 rides like this one would miss the promise.`,
    },
    {
      id: "ISOLATION_KINEMATIC_GATE",
      name: "Careful ride",
      status: score > 0 ? "BLOCK" : "PASS",
      detail:
        score > 0
          ? `A ${tilt.toFixed(1)}° tilt and a ${g.toFixed(2)} g knock don't look like a careful ride.`
          : `A ${tilt.toFixed(1)}° tilt and a ${g.toFixed(2)} g knock are normal for the road.`,
    },
  ];

  return {
    rideMinutes: { low: round(low, 1), mid: round(mid, 1), high: round(high, 1) },
    predictedArrivalTempC: round(usual, 2),
    predictedThermalDriftC: round(drift, 2),
    conformalLowerTempC: round(Math.min(quick, slow), 2),
    conformalUpperTempC: round(Math.max(quick, slow), 2),
    delayRiskProbability: round(late, 4),
    anomalyScore: round(score, 4),
    isCustodyAnomaly: score > 0,
    districtInDistribution: inDistribution,
    artifactVerified: intact,
    runtimeGates,
    overallGateDecision:
      (["BLOCK", "WARN"] as const).find((s) => runtimeGates.some((gate) => gate.status === s)) ?? "PASS",
  };
}

/** Everything about the models except the models themselves. */
export function getMlRegistryReport() {
  return {
    modelVersion: `ride ${ride.version}, custody ${custody.version}`,
    source: ride.source,
    licence: ride.licence,
    acknowledgement: ride.acknowledgement,
    runtimeIntegrityOk: verifyModelArtifactIntegrity(),
    artifactSha256: ride.sha256,
    counts: ride.counts,
    gates: ride.checks,
    ride: ride.metrics,
    custody: custody.metrics,
  };
}
