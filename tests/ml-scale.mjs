// A million made-up deliveries through the engine the site runs, looking for answers that can't be right.
// With a file of real rides (see ml/train_ride_time.py) it also replays those and re-measures the accuracy.
//   npx tsx tests/ml-scale.mjs [count] [unseen-rides.csv]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { predictLate, predictLogRide, runMlInference, TRAINED_DISTRICTS } from "../src/lib/ml/engine";
import model from "../src/lib/ml/ride-model.json";

const N = Number(process.argv[2] ?? 1_000_000);
let seed = 20261222;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (lo, hi) => lo + rand() * (hi - lo);

const wrong = {};
const flag = (name, bad, input) => {
  if (bad) (wrong[name] ??= []).push(input);
};
const started = Date.now();
const PER = 4; // each delivery is asked again further away, in the better box, and with a quicker rider
for (let i = 0; i < N / PER; i++) {
  const input = {
    targetTempC: rand() < 0.7 ? between(40, 90) : between(-5, 10),
    ambientTempC: between(-20, 45),
    distanceKm: between(0.05, 10),
    courierSpeedKmh: between(4, 60),
    thermalVaultUpgrade: false,
    prepWaitMin: between(0, 30),
    maxTiltDeg: between(0, 40),
    gForcePeak: between(0.9, 5),
    district: TRAINED_DISTRICTS[i % TRAINED_DISTRICTS.length],
    carried: 1 + Math.floor(rand() * 8),
    hourOfDay: Math.floor(rand() * 24),
    weekend: rand() < 0.3,
    promisedMin: between(20, 60),
  };
  const r = runMlInference(input);
  const [cold, hot] = [input.targetTempC, input.ambientTempC].sort((a, b) => a - b);
  const temps = [r.conformalLowerTempC, r.predictedArrivalTempC, r.conformalUpperTempC];
  flag("not a number", ![...temps, r.delayRiskProbability, r.anomalyScore, r.rideMinutes.mid].every(Number.isFinite), input);
  flag("range out of order", !(temps[0] <= temps[1] && temps[1] <= temps[2]), input);
  flag("past the outside temperature", temps[0] < cold - 0.01 || temps[2] > hot + 0.01, input);
  flag("odds outside 0 to 1", r.delayRiskProbability < 0 || r.delayRiskProbability > 1, input);
  flag("ride out of order", !(r.rideMinutes.low <= r.rideMinutes.mid && r.rideMinutes.mid <= r.rideMinutes.high), input);

  const further = runMlInference({ ...input, distanceKm: Math.min(10, input.distanceKm + between(0, 3)) });
  flag("further away but quicker", further.rideMinutes.mid < r.rideMinutes.mid, input);
  flag("further away but less often late", further.delayRiskProbability < r.delayRiskProbability, input);
  flag("further away but better kept", further.predictedThermalDriftC < r.predictedThermalDriftC, input);
  const boxed = runMlInference({ ...input, thermalVaultUpgrade: true });
  flag("better box but worse kept", boxed.predictedThermalDriftC > r.predictedThermalDriftC, input);
  const quicker = runMlInference({ ...input, courierSpeedKmh: input.courierSpeedKmh * 1.3 });
  flag("quicker rider but slower", quicker.rideMinutes.mid > r.rideMinutes.mid, input);
}
const seconds = (Date.now() - started) / 1000;
for (const [name, cases] of Object.entries(wrong)) console.log("WRONG", name, cases.length, JSON.stringify(cases[0]));
assert.deepEqual(Object.keys(wrong), []);
console.log(`[PASS] ${N.toLocaleString("en-US")} predictions, none impossible (${((seconds / N) * 1e6).toFixed(0)} µs each)`);

const file = process.argv[3];
if (file) {
  const rows = readFileSync(file, "utf8").trim().split("\n").map((l) => l.split(",").map(Number));
  for (const [name, isNew] of [["laterDays", 0], ["newAreas", 1]]) {
    const part = rows.filter((r) => r[8] === isNew).map((r) => {
      const mu = predictLogRide(r.slice(0, 5));
      const [lo, mid, hi] = model.model.errorQuantiles[Math.min(r[1], 4) - 1].map((e) => Math.exp(mu + e));
      return { error: Math.abs(r[6] - mid), inside: r[6] >= lo && r[6] <= hi, late: r[7], p: predictLate(mu, r[5]) };
    });
    const mean = (f) => part.reduce((n, r) => n + f(r), 0) / part.length;
    const ranked = [...part].sort((a, b) => a.p - b.p);
    const lates = part.filter((r) => r.late).length;
    const auc = (ranked.reduce((n, r, i) => n + (r.late ? i + 1 : 0), 0) - (lates * (lates + 1)) / 2) / (lates * (part.length - lates));
    const got = { rides: part.length, mae: mean((r) => r.error), inside: mean((r) => +r.inside) * 100, auc };
    const said = model.metrics[name];
    assert.equal(got.rides, said.rides);
    assert.ok(Math.abs(got.mae - said.maeMinutes) < 0.01 && Math.abs(got.inside - said.rangeCoveragePct) < 0.1 && Math.abs(got.auc - said.lateAuc) < 0.002);
    console.log(`[PASS] ${name}: ${got.rides.toLocaleString("en-US")} real rides replayed, ${got.mae.toFixed(2)} min off, ${got.inside.toFixed(1)}% inside the range, AUC ${got.auc.toFixed(3)}`);
  }
}
