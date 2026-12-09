import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  encodeFeatures,
  runMlInference,
  TRAINED_DISTRICTS,
  verifyModelArtifactIntegrity,
} from "../src/lib/ml/engine";

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

assert.equal(
  verifyModelArtifactIntegrity(),
  true,
  "Runtime canonical SHA-256 verification of model-registry.json must pass"
);

const rand = mulberry32(20261208);
const N = 1000;
const inputs = [];
const featureVectors = [];

for (let i = 0; i < N; i += 1) {
  const isHot = rand() < 0.72;
  const targetTempC = isHot ? 54 + rand() * 19 : 2 + rand() * 4.5;
  const distanceKm = 0.5 + rand() * 7.8;
  const courierSpeedKmh = 7.5 + rand() * 34;
  const ambientTempC = -7 + rand() * 44;
  const thermalVaultUpgrade = rand() < 0.6;
  const prepWaitMin = 2 + rand() * 16;
  const anom = rand() < 0.08;
  const maxTiltDeg = anom ? 4.5 + rand() * 14 : 0.2 + rand() * 3.5;
  const gForcePeak = anom ? 1.4 + rand() * 1.5 : 0.98 + rand() * 0.3;
  const tiltJerkDegS = anom ? 3.5 + rand() * 15 : 0.15 + rand() * 1.9;
  const sustainedTiltSec = anom ? 5 + rand() * 38 : rand() * 3.0;
  const sign = ambientTempC <= targetTempC ? -1 : 1;
  const thermalSlopeCMin = anom ? sign * (0.35 + rand() * 1.4) : sign * (0.04 + rand() * 0.22);
  const district = TRAINED_DISTRICTS[Math.floor(rand() * TRAINED_DISTRICTS.length)];

  const input = {
    targetTempC,
    distanceKm,
    courierSpeedKmh,
    ambientTempC,
    thermalVaultUpgrade,
    prepWaitMin,
    maxTiltDeg,
    gForcePeak,
    tiltJerkDegS,
    sustainedTiltSec,
    thermalSlopeCMin,
    district,
  };
  inputs.push(input);
  featureVectors.push(encodeFeatures(input).vector);
}

const pyRaw = execFileSync("python", ["ml/train_and_gate.py", "--predict-stdin"], {
  input: JSON.stringify({ vectors: featureVectors }),
  encoding: "utf8",
  maxBuffer: 10 * 1024 * 1024,
});
const pyResult = JSON.parse(pyRaw);
assert.equal(pyResult.predictions.length, N);

// The committed registry is built on Linux CI (the canonical platform). Other
// OSes can train a slightly different model from the same seed, so compare
// sklearn and TypeScript only when this machine reproduced the committed model.
const committedSha = JSON.parse(
  readFileSync(new URL("../src/lib/ml/model-registry.json", import.meta.url), "utf8")
).artifactSha256;
if (pyResult.artifactSha256 !== committedSha) {
  const msg =
    `Local retrain (${String(pyResult.artifactSha256).slice(0, 12)}) differs from the committed ` +
    `CI-built registry (${String(committedSha).slice(0, 12)}); Python-TS parity is enforced on CI.`;
  if (process.env.CI) {
    assert.fail(msg);
  }
  console.log(`[SKIP] ${msg}`);
  process.exit(0);
}

let maxDriftErr = 0;
let maxLoErr = 0;
let maxHiErr = 0;
let maxDelayErr = 0;
let maxAnomErr = 0;

for (let i = 0; i < N; i += 1) {
  const tsRes = runMlInference(inputs[i]);
  const pyRes = pyResult.predictions[i];

  maxDriftErr = Math.max(maxDriftErr, Math.abs(tsRes.rawOutputs.driftC - pyRes.rawDriftC));
  maxLoErr = Math.max(maxLoErr, Math.abs(tsRes.rawOutputs.driftLowC - pyRes.rawDriftLowC));
  maxHiErr = Math.max(maxHiErr, Math.abs(tsRes.rawOutputs.driftHighC - pyRes.rawDriftHighC));
  maxDelayErr = Math.max(maxDelayErr, Math.abs(tsRes.rawOutputs.delayRisk - pyRes.rawDelayRisk));
  maxAnomErr = Math.max(maxAnomErr, Math.abs(tsRes.rawOutputs.anomalyScore - pyRes.rawAnomalyScore));
}

assert.ok(maxDriftErr < 1e-6, `Point drift parity exceeded 1e-6: ${maxDriftErr}`);
assert.ok(maxLoErr < 1e-6, `CQR lower parity exceeded 1e-6: ${maxLoErr}`);
assert.ok(maxHiErr < 1e-6, `CQR upper parity exceeded 1e-6: ${maxHiErr}`);
assert.ok(maxDelayErr < 1e-6, `Delay Platt parity exceeded 1e-6: ${maxDelayErr}`);
assert.ok(maxAnomErr < 1e-6, `IsolationForest score parity exceeded 1e-6: ${maxAnomErr}`);

// Verify explicit OOD BLOCK behavior
const oodDistrict = runMlInference({ ...inputs[0], district: "Bronx" });
assert.equal(oodDistrict.districtInDistribution, false);
assert.equal(oodDistrict.overallGateDecision, "BLOCK");

const oodDistance = runMlInference({ ...inputs[0], distanceKm: 32.0 });
assert.equal(oodDistance.overallGateDecision, "BLOCK");

console.log("[PASS] 1,000-vector Python scikit-learn <-> TypeScript inference parity verified:");
console.log(`       maxDriftErr=${maxDriftErr.toExponential(3)}, maxLoErr=${maxLoErr.toExponential(3)}, maxHiErr=${maxHiErr.toExponential(3)}`);
console.log(`       maxDelayErr=${maxDelayErr.toExponential(3)}, maxAnomErr=${maxAnomErr.toExponential(3)}`);
console.log("[PASS] Canonical SHA-256 integrity & OOD BLOCK checks PASSED!");
