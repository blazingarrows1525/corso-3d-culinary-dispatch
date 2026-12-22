import assert from "node:assert/strict";
import test from "node:test";
import { custodyScore, predictLate, predictLogRide, verifyModelArtifactIntegrity } from "../src/lib/ml/engine";
import custodyModel from "../src/lib/ml/custody-model.json";
import rideModel from "../src/lib/ml/ride-model.json";
import custodyFixture from "./fixtures/custody-parity.json";
import rideFixture from "./fixtures/ride-parity.json";

/** The site runs the models in TypeScript. These 2,000 answers came from the Python that trained them. */
const worst = (mine: number[], theirs: number[]) => Math.max(...mine.map((v, i) => Math.abs(v - theirs[i])));

test("model files are the ones training wrote", () => {
  assert.equal(verifyModelArtifactIntegrity(), true);
});

test("model numbers survive a bundler that reprints them", () => {
  const fragile: number[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "number") {
      if (Number(v.toPrecision(15)) !== v) fragile.push(v);
    } else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk([rideModel.model, custodyModel.model]);
  assert.deepEqual(fragile.slice(0, 5), [], "More than 15 significant digits can change by one in the last place");
});

test("ride time and late odds match LightGBM and scikit-learn", () => {
  const logRide = rideFixture.inputs.map(predictLogRide);
  assert.ok(worst(logRide, rideFixture.logRide) < 1e-9);
  const late = logRide.map((v, i) => predictLate(v, rideFixture.minutesLeft[i]));
  assert.ok(worst(late, rideFixture.late) < 1e-9);
});

test("handling score matches scikit-learn", () => {
  assert.ok(worst(custodyFixture.inputs.map(custodyScore), custodyFixture.score) < 1e-9);
});
