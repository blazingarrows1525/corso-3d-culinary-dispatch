import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bundledRegistryData from "./model-registry.json";

type RegistryShape = typeof bundledRegistryData;

let cachedRegistry: RegistryShape | null = null;

function getRegistryData(): RegistryShape {
  if (cachedRegistry) return cachedRegistry;
  try {
    const diskPath = path.join(process.cwd(), "src", "lib", "ml", "model-registry.json");
    if (fs.existsSync(diskPath)) {
      cachedRegistry = JSON.parse(fs.readFileSync(diskPath, "utf8")) as RegistryShape;
      return cachedRegistry;
    }
  } catch {
    // Fallback to static bundle when filesystem file is unavailable
  }
  cachedRegistry = bundledRegistryData;
  return cachedRegistry;
}

export interface HistTreeNodeSet {
  feature: number[];
  numThreshold: number[];
  left: number[];
  right: number[];
  isLeaf: number[];
  value: number[];
}

export interface HistModelSet {
  baseline: number;
  trees: HistTreeNodeSet[];
}

export interface DecisionTreeNodeSet {
  childrenLeft: number[];
  childrenRight: number[];
  feature: number[];
  threshold: number[];
  value: number[];
}

export interface IsoTreeNodeSet {
  childrenLeft: number[];
  childrenRight: number[];
  feature: number[];
  threshold: number[];
  leafDepth: number[];
}

export interface MlTelemetryInput {
  targetTempC: number;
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
  thermalSlopeCMin?: number;
}

export interface RuntimeGateCheck {
  id: string;
  name: string;
  status: "PASS" | "WARN" | "BLOCK";
  detail: string;
}

export interface MlInferenceResult {
  predictedArrivalTempC: number;
  predictedThermalDriftC: number;
  conformalLowerTempC: number;
  conformalUpperTempC: number;
  conformalDriftLowC: number;
  conformalDriftHighC: number;
  delayRiskProbability: number;
  delayRiskRawRfProbability: number;
  anomalyScore: number;
  isCustodyAnomaly: boolean;
  districtInDistribution: boolean;
  artifactVerified: boolean;
  runtimeGates: RuntimeGateCheck[];
  overallGateDecision: "PASS" | "WARN" | "BLOCK";
  rawOutputs: {
    driftC: number;
    driftLowC: number;
    driftHighC: number;
    delayRisk: number;
    rfProb: number;
    anomalyScore: number;
  };
}

export const TRAINED_DISTRICTS = bundledRegistryData.districts as readonly string[];

function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`)
    .join(",")}}`;
}

export function computeCanonicalModelsSha256(
  modelsObj: unknown = getRegistryData().models
): string {
  const canonical = canonicalJsonStringify(modelsObj);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function verifyModelArtifactIntegrity(): boolean {
  const registryData = getRegistryData();
  const digest = registryData.artifactSha256;
  if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) {
    return false;
  }
  const models = registryData.models;
  if (
    !models?.thermalDriftRegressor?.trees?.length ||
    !models?.conformalQuantileLow?.trees?.length ||
    !models?.conformalQuantileHigh?.trees?.length ||
    !models?.delayClassifier?.trees?.length ||
    !models?.anomalyDetector?.trees?.length
  ) {
    return false;
  }
  return computeCanonicalModelsSha256(models) === digest;
}

export function newtonPriorDriftC(input: {
  targetTempC: number;
  distanceKm: number;
  courierSpeedKmh: number;
  ambientTempC: number;
  thermalVaultUpgrade: boolean;
  prepWaitMin: number;
}): number {
  const transitHours =
    input.distanceKm / Math.max(4.0, input.courierSpeedKmh) +
    (input.prepWaitMin / 60.0) * 0.35;
  const baseK = input.thermalVaultUpgrade ? 0.135 : 0.345;
  const effectiveK = baseK * (1.0 + 0.024 * input.distanceKm);
  const deltaEnv = Math.abs(input.targetTempC - input.ambientTempC);
  return deltaEnv * (1.0 - Math.exp(-effectiveK * transitHours * 1.45));
}

export function deriveKinematicFeaturesFromTelemetry(
  points: Array<{ tempC: number; tiltDeg: number; gForce: number; recordedAt: string }>,
  fallback: { targetTempC: number; distanceKm: number; courierSpeedKmh: number; ambientTempC: number; thermalVaultUpgrade: boolean; prepWaitMin: number }
): {
  maxTiltDeg: number;
  gForcePeak: number;
  avgSpeedHint?: number;
  tiltJerkDegS: number;
  sustainedTiltSec: number;
  thermalSlopeCMin: number;
} {
  if (!points || points.length === 0) {
    const transitMin = Math.max(
      6.0,
      (fallback.distanceKm / Math.max(4.0, fallback.courierSpeedKmh)) * 60.0 +
        fallback.prepWaitMin * 0.4
    );
    const sign = fallback.ambientTempC <= fallback.targetTempC ? -1 : 1;
    const prior = newtonPriorDriftC(fallback);
    return {
      maxTiltDeg: 1.1,
      gForcePeak: 1.03,
      tiltJerkDegS: 0.45,
      sustainedTiltSec: 0.5,
      thermalSlopeCMin: Number(((sign * prior) / transitMin).toFixed(4)),
    };
  }

  let maxTiltDeg = 0;
  let gForcePeak = 1.0;
  let tiltJerkDegS = 0.4;
  let sustainedTiltSec = 0;

  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    if (p.tiltDeg > maxTiltDeg) maxTiltDeg = p.tiltDeg;
    if (p.gForce > gForcePeak) gForcePeak = p.gForce;
    if (i > 0) {
      const prev = points[i - 1];
      const dtSec = Math.max(
        1.5,
        Math.abs(Date.parse(p.recordedAt) - Date.parse(prev.recordedAt)) / 1000 || 30
      );
      const jerk = Math.abs(p.tiltDeg - prev.tiltDeg) / Math.min(8, dtSec);
      if (jerk > tiltJerkDegS) tiltJerkDegS = jerk;
      if (p.tiltDeg > 4.0) {
        sustainedTiltSec += Math.min(20, dtSec);
      }
    } else if (p.tiltDeg > 4.0) {
      sustainedTiltSec += 4;
    }
  }

  let thermalSlopeCMin: number;
  if (points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    const dtMin = Math.max(
      4.0,
      (Date.parse(last.recordedAt) - Date.parse(first.recordedAt)) / 60_000 || 10
    );
    thermalSlopeCMin = (last.tempC - first.tempC) / dtMin;
  } else {
    const transitMin = Math.max(
      6.0,
      (fallback.distanceKm / Math.max(4.0, fallback.courierSpeedKmh)) * 60.0
    );
    const sign = fallback.ambientTempC <= fallback.targetTempC ? -1 : 1;
    thermalSlopeCMin = (sign * newtonPriorDriftC(fallback)) / transitMin;
  }

  return {
    maxTiltDeg: Number(maxTiltDeg.toFixed(2)),
    gForcePeak: Number(gForcePeak.toFixed(2)),
    tiltJerkDegS: Number(tiltJerkDegS.toFixed(3)),
    sustainedTiltSec: Number(sustainedTiltSec.toFixed(2)),
    thermalSlopeCMin: Number(thermalSlopeCMin.toFixed(4)),
  };
}

function traverseHistTree(tree: HistTreeNodeSet, vec: number[]): number {
  let node = 0;
  while (tree.isLeaf[node] === 0) {
    const featIdx = tree.feature[node];
    const thresh = tree.numThreshold[node];
    node = vec[featIdx] < thresh ? tree.left[node] : tree.right[node];
  }
  return tree.value[node];
}

function predictHistModel(model: HistModelSet, vec: number[]): number {
  let total = model.baseline;
  for (const tree of model.trees) {
    total += traverseHistTree(tree, vec);
  }
  return total;
}

function traverseRfTree(tree: DecisionTreeNodeSet, vec: number[]): number {
  let node = 0;
  while (tree.childrenLeft[node] !== -1) {
    const featIdx = tree.feature[node];
    const thresh = tree.threshold[node];
    node = vec[featIdx] <= thresh ? tree.childrenLeft[node] : tree.childrenRight[node];
  }
  return tree.value[node];
}

function traverseIsoTree(tree: IsoTreeNodeSet, vec: number[]): number {
  let node = 0;
  while (tree.childrenLeft[node] !== -1) {
    const featIdx = tree.feature[node];
    const thresh = tree.threshold[node];
    node = vec[featIdx] <= thresh ? tree.childrenLeft[node] : tree.childrenRight[node];
  }
  return tree.leafDepth[node];
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

export function resolveDistrictIndex(district: string): { index: number; inDistribution: boolean } {
  const norm = district.trim().toLowerCase();
  const idx = TRAINED_DISTRICTS.findIndex((d) => {
    const ld = d.toLowerCase();
    return norm === ld || norm.includes(ld);
  });
  return { index: idx === -1 ? -1 : idx, inDistribution: idx !== -1 };
}

export function encodeFeatures(input: MlTelemetryInput): {
  vector: number[];
  districtInDistribution: boolean;
} {
  const dist = resolveDistrictIndex(input.district);
  const transitMin = Math.max(
    6.0,
    (input.distanceKm / Math.max(4.0, input.courierSpeedKmh)) * 60.0 +
      input.prepWaitMin * 0.4
  );
  const priorDrift = newtonPriorDriftC(input);
  const signToAmbient = input.ambientTempC <= input.targetTempC ? -1 : 1;

  // When single-snapshot stress testing omits sequence derivatives, compute consistent kinematics
  const tiltJerk =
    input.tiltJerkDegS ??
    Number((0.35 + Math.max(0, input.maxTiltDeg - 2.2) * 0.62 + Math.max(0, input.gForcePeak - 1.2) * 2.4).toFixed(4));
  const sustainedTilt =
    input.sustainedTiltSec ??
    Number((input.maxTiltDeg > 4.0 ? (input.maxTiltDeg - 2.5) * 1.85 : Math.max(0, input.maxTiltDeg * 0.45)).toFixed(4));
  const thermalSlope =
    input.thermalSlopeCMin ??
    Number(((signToAmbient * priorDrift) / transitMin).toFixed(4));

  return {
    districtInDistribution: dist.inDistribution,
    vector: [
      input.targetTempC,
      input.distanceKm,
      input.courierSpeedKmh,
      input.ambientTempC,
      input.thermalVaultUpgrade ? 1 : 0,
      input.prepWaitMin,
      input.maxTiltDeg,
      input.gForcePeak,
      dist.index,
      tiltJerk,
      sustainedTilt,
      thermalSlope,
    ],
  };
}

export function runMlInference(input: MlTelemetryInput): MlInferenceResult {
  const registryData = getRegistryData();
  const { vector: vec, districtInDistribution } = encodeFeatures(input);
  const artifactVerified = verifyModelArtifactIntegrity();
  const models = registryData.models;

  // 1. Newton Cooling Physics Prior + Monotonic HGB Residual + Split CQR 90% Interval
  const priorDrift = newtonPriorDriftC(input);
  const rawDriftC = Math.max(
    0,
    priorDrift + predictHistModel(models.thermalDriftRegressor as HistModelSet, vec)
  );
  const cqrMargin = Number(models.conformalCqrMarginC ?? 0);
  const rawDriftLowC = Math.max(
    0,
    priorDrift + predictHistModel(models.conformalQuantileLow as HistModelSet, vec) - cqrMargin
  );
  const rawDriftHighC = Math.max(
    rawDriftLowC,
    priorDrift + predictHistModel(models.conformalQuantileHigh as HistModelSet, vec) + cqrMargin
  );

  const signToAmbient = input.ambientTempC <= input.targetTempC ? -1 : 1;
  const rawPredictedArrivalTempC = input.targetTempC + signToAmbient * rawDriftC;
  const rawTempA = input.targetTempC + signToAmbient * rawDriftLowC;
  const rawTempB = input.targetTempC + signToAmbient * rawDriftHighC;
  const rawTempLo = Math.min(rawTempA, rawTempB);
  const rawTempHi = Math.max(rawTempA, rawTempB);

  // 2. Random Forest + Out-of-Group Platt Sigmoid Calibration Delay Classifier
  const dClf = models.delayClassifier;
  let probSum = 0;
  for (const tree of dClf.trees as DecisionTreeNodeSet[]) {
    probSum += traverseRfTree(tree, vec);
  }
  const rawRfProb = probSum / dClf.trees.length;
  const logit = dClf.plattCoef * rawRfProb + dClf.plattIntercept;
  const calProb = 1 / (1 + Math.exp(-logit));

  // 3. Kinematic Time-Series IsolationForest Custody Anomaly Detector
  const aDet = models.anomalyDetector;
  const aVec = aDet.featureIndices.map(
    (colIdx, j) =>
      (vec[colIdx] - aDet.robustCenter[j]) / Math.max(1e-9, aDet.robustScale[j])
  );
  let depthSum = 0;
  for (const tree of aDet.trees as IsoTreeNodeSet[]) {
    depthSum += traverseIsoTree(tree, aVec);
  }
  const avgDepth = depthSum / aDet.trees.length;
  const cNorm = cFactor(aDet.maxSamples);
  const isoS = Math.pow(2, -avgDepth / cNorm);
  const decisionFunc = -isoS - aDet.offset;
  const rawAnomalyScore = -decisionFunc;
  const isCustodyAnomaly = decisionFunc < 0;

  // 4. Runtime Domain, OOD, Integrity & SLA Gates
  const physicalInBounds =
    vec.every((n) => Number.isFinite(n)) &&
    input.distanceKm >= 0.1 &&
    input.distanceKm <= 20 &&
    input.courierSpeedKmh >= 1 &&
    input.courierSpeedKmh <= 85 &&
    input.targetTempC >= -10 &&
    input.targetTempC <= 110 &&
    input.ambientTempC >= -20 &&
    input.ambientTempC <= 50;

  const domainStatus: "PASS" | "BLOCK" =
    physicalInBounds && districtInDistribution && artifactVerified ? "PASS" : "BLOCK";

  const predictedThermalDriftC = Number(rawDriftC.toFixed(2));
  const predictedArrivalTempC = Number(rawPredictedArrivalTempC.toFixed(2));
  const conformalDriftLowC = Number(rawDriftLowC.toFixed(2));
  const conformalDriftHighC = Number(rawDriftHighC.toFixed(2));
  const conformalLowerTempC = Number(rawTempLo.toFixed(2));
  const conformalUpperTempC = Number(rawTempHi.toFixed(2));
  const anomalyScore = Number(rawAnomalyScore.toFixed(4));

  const runtimeGates: RuntimeGateCheck[] = [
    {
      id: "RUNTIME_OOD_AND_INTEGRITY_CONTRACT",
      name: "OOD Domain & Artifact SHA-256 Gate",
      status: domainStatus,
      detail: !artifactVerified
        ? "Model artifact canonical SHA-256 verification failed"
        : !districtInDistribution
          ? `Out-of-distribution district "${input.district}" outside trained service envelope (${TRAINED_DISTRICTS.join(", ")})`
          : !physicalInBounds
            ? "Out-of-bounds or non-finite physical sensor reading detected"
            : `Canonical SHA-256 verified • in-distribution district (${TRAINED_DISTRICTS[vec[8]]})`,
    },
    {
      id: "THERMAL_EXCURSION_CQR_GATE",
      name: "Thermal Excursion & 90% CQR Bound Gate",
      status:
        rawDriftC <= 3.0
          ? "PASS"
          : rawDriftC <= 5.5
            ? "WARN"
            : "BLOCK",
      detail: `Pred drift ${predictedThermalDriftC}°C • 90% CQR [${conformalLowerTempC}°C, ${conformalUpperTempC}°C] (${registryData.metrics.thermal.conformalEmpiricalCoveragePct}% empirical coverage)`,
    },
    {
      id: "CALIBRATED_SLA_RISK_GATE",
      name: "Platt Calibrated Late-SLA Gate",
      status: calProb < 0.35 ? "PASS" : calProb < 0.65 ? "WARN" : "BLOCK",
      detail: `Calibrated late risk ${(calProb * 100).toFixed(1)}% (Holdout ECE ${registryData.metrics.delay.ece})`,
    },
    {
      id: "ISOLATION_KINEMATIC_GATE",
      name: "Kinematic Time-Series IsolationForest Gate",
      status: !isCustodyAnomaly ? "PASS" : "BLOCK",
      detail: !isCustodyAnomaly
        ? `Nominal kinematics (tilt ${input.maxTiltDeg}°, jerk ${vec[9].toFixed(2)}°/s, sustained ${vec[10].toFixed(1)}s, score ${anomalyScore})`
        : `Custody shock anomaly (score ${anomalyScore} > 0; tilt ${input.maxTiltDeg}°, jerk ${vec[9].toFixed(2)}°/s, sustained ${vec[10].toFixed(1)}s)`,
    },
  ];

  const overallGateDecision = runtimeGates.some((g) => g.status === "BLOCK")
    ? "BLOCK"
    : runtimeGates.some((g) => g.status === "WARN")
      ? "WARN"
      : "PASS";

  return {
    predictedArrivalTempC,
    predictedThermalDriftC,
    conformalLowerTempC,
    conformalUpperTempC,
    conformalDriftLowC,
    conformalDriftHighC,
    delayRiskProbability: Number(calProb.toFixed(4)),
    delayRiskRawRfProbability: Number(rawRfProb.toFixed(4)),
    anomalyScore,
    isCustodyAnomaly,
    districtInDistribution,
    artifactVerified,
    runtimeGates,
    overallGateDecision,
    rawOutputs: {
      driftC: rawDriftC,
      driftLowC: rawDriftLowC,
      driftHighC: rawDriftHighC,
      delayRisk: calProb,
      rfProb: rawRfProb,
      anomalyScore: rawAnomalyScore,
    },
  };
}

export function getMlRegistryReport() {
  const registryData = getRegistryData();
  return {
    modelVersion: registryData.modelVersion,
    trainedAt: registryData.trainedAt,
    promotionStatus: registryData.promotionStatus,
    artifactSha256: registryData.artifactSha256,
    runtimeIntegrityOk: verifyModelArtifactIntegrity(),
    runtimeTag: registryData.artifactSha256.slice(0, 12),
    datasetSamples: registryData.datasetSamples,
    trainSamples: registryData.trainSamples,
    calibrationSamples: registryData.calibrationSamples,
    holdoutSamples: registryData.holdoutSamples,
    districts: registryData.districts,
    gates: registryData.gates,
    metrics: registryData.metrics,
  };
}
