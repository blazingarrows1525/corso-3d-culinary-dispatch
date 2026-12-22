"use client";

import { useState } from "react";
import { Cpu, RefreshCw, SlidersHorizontal } from "lucide-react";

export interface RuntimeGateCheck {
  id: string;
  name: string;
  status: "PASS" | "WARN" | "BLOCK";
  detail: string;
}

export interface MlInferenceView {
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
}

export interface StressInput {
  targetTempC: number;
  distanceKm: number;
  courierSpeedKmh: number;
  ambientTempC: number;
  thermalVaultUpgrade: boolean;
  prepWaitMin: number;
  maxTiltDeg: number;
  gForcePeak: number;
  tiltJerkDegS: number;
  sustainedTiltSec: number;
  district: string;
}

const DEFAULT_STRESS: StressInput = {
  targetTempC: 64,
  distanceKm: 2.8,
  courierSpeedKmh: 26,
  ambientTempC: 16,
  thermalVaultUpgrade: true,
  prepWaitMin: 6,
  maxTiltDeg: 1.4,
  gForcePeak: 1.05,
  tiltJerkDegS: 0.45,
  sustainedTiltSec: 0.5,
  district: "SoHo",
};

const PRESETS: { label: string; badge: string; input: StressInput }[] = [
  {
    label: "Nominal Vault Run",
    badge: "PASS",
    input: DEFAULT_STRESS,
  },
  {
    label: "Long Cold Excursion",
    badge: "WARN",
    input: {
      targetTempC: 66,
      distanceKm: 6.4,
      courierSpeedKmh: 16,
      ambientTempC: 2,
      thermalVaultUpgrade: false,
      prepWaitMin: 15,
      maxTiltDeg: 2.8,
      gForcePeak: 1.25,
      tiltJerkDegS: 0.9,
      sustainedTiltSec: 1.2,
      district: "Greenwich",
    },
  },
  {
    label: "Drop Shock / Tamper",
    badge: "BLOCK",
    input: {
      targetTempC: 64,
      distanceKm: 2.5,
      courierSpeedKmh: 28,
      ambientTempC: 18,
      thermalVaultUpgrade: true,
      prepWaitMin: 5,
      maxTiltDeg: 18.5,
      gForcePeak: 2.85,
      tiltJerkDegS: 12.4,
      sustainedTiltSec: 22.0,
      district: "Tribeca",
    },
  },
  {
    label: "Out-of-Distribution Zone",
    badge: "BLOCK",
    input: {
      ...DEFAULT_STRESS,
      district: "Bronx",
    },
  },
];

export function decisionBadge(status: "PASS" | "WARN" | "BLOCK") {
  if (status === "PASS") {
    return "border-ok/40 bg-ok/10 text-ok";
  }
  if (status === "WARN") {
    return "border-warn/40 bg-warn/10 text-warn";
  }
  return "border-bad/40 bg-bad/10 text-bad";
}

export function MlStressSimulator({
  initialStress,
}: {
  initialStress: MlInferenceView;
}) {
  const [stressInput, setStressInput] = useState<StressInput>(DEFAULT_STRESS);
  const [stressResult, setStressResult] = useState<MlInferenceView>(initialStress);
  const [runningStress, setRunningStress] = useState(false);
  const [showSliders, setShowSliders] = useState(false);
  const [showSubGates, setShowSubGates] = useState(false);

  async function runStressTest(nextInput: StressInput) {
    setRunningStress(true);
    try {
      const res = await fetch("/api/ml/gates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextInput),
      });
      if (res.ok) {
        const json = (await res.json()) as { inference: MlInferenceView };
        setStressResult(json.inference);
      }
    } finally {
      setRunningStress(false);
    }
  }

  return (
    <section
      aria-labelledby="stress-sim-heading"
      className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6 border border-line-strong"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2
            id="stress-sim-heading"
            className="font-display text-2xl font-semibold text-ink flex items-center gap-2"
          >
            <SlidersHorizontal className="h-5 w-5 text-heat" />
            <span>Interactive Conformal, Kinematic &amp; OOD Stress-Test</span>
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            Perturb route distance, courier velocity, ambient cold, Thermal Vault, tilt/jerk/duration shocks, or test out-of-distribution zones (<code className="text-ink">POST /api/ml/gates</code>).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setStressInput(preset.input);
                void runStressTest(preset.input);
              }}
              className={`rounded-xl border px-3 py-2 text-xs font-medium hover:bg-ink/10 transition cursor-pointer min-h-[44px] ${decisionBadge(
                preset.badge as "PASS" | "WARN" | "BLOCK"
              )}`}
            >
              {preset.label} ({preset.badge})
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-3 min-w-0">
          <div className="rounded-xl border border-line bg-paper-2 p-3.5 space-y-2.5">
            <div className="flex justify-between font-mono-tech text-xs text-ink">
              <span className="text-ink-2">VECTOR</span>
              <span>
                {stressInput.district} • {stressInput.distanceKm} km • {stressInput.targetTempC}°C/{stressInput.ambientTempC}°C • {stressInput.maxTiltDeg}°/{stressInput.gForcePeak}G
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSliders((v) => !v)}
              className="w-full rounded-xl border border-line bg-ink/[0.04] px-4 py-2 text-xs font-medium text-ink hover:bg-ink/10 cursor-pointer min-h-[44px]"
            >
              {showSliders
                ? "Hide Manual Feature Sliders"
                : "Tune Manual Telemetry Sliders (9 Features)"}
            </button>
          </div>

          {showSliders ? (
            <div className="grid gap-4 sm:grid-cols-2 min-w-0">
          <label className="rounded-2xl border border-line bg-paper-2 p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-ink-2">Target Temp</span>
              <span className="font-mono-tech text-ink">{stressInput.targetTempC}°C</span>
            </div>
            <input
              type="range"
              min={-4}
              max={78}
              step={1}
              value={stressInput.targetTempC}
              onChange={(e) =>
                setStressInput((p) => ({ ...p, targetTempC: Number(e.target.value) }))
              }
              className="w-full accent-[#ff6b2c]"
            />
          </label>

          <label className="rounded-2xl border border-line bg-paper-2 p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-ink-2">Route Distance</span>
              <span className="font-mono-tech text-ink">{stressInput.distanceKm} km</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={9}
              step={0.1}
              value={stressInput.distanceKm}
              onChange={(e) =>
                setStressInput((p) => ({ ...p, distanceKm: Number(e.target.value) }))
              }
              className="w-full accent-[#ff6b2c]"
            />
          </label>

          <label className="rounded-2xl border border-line bg-paper-2 p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-ink-2">Courier Speed</span>
              <span className="font-mono-tech text-ink">{stressInput.courierSpeedKmh} km/h</span>
            </div>
            <input
              type="range"
              min={5}
              max={45}
              step={0.5}
              value={stressInput.courierSpeedKmh}
              onChange={(e) =>
                setStressInput((p) => ({ ...p, courierSpeedKmh: Number(e.target.value) }))
              }
              className="w-full accent-[#22d3a6]"
            />
          </label>

          <label className="rounded-2xl border border-line bg-paper-2 p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-ink-2">Ambient Weather</span>
              <span className="font-mono-tech text-ink">{stressInput.ambientTempC}°C</span>
            </div>
            <input
              type="range"
              min={-8}
              max={38}
              step={1}
              value={stressInput.ambientTempC}
              onChange={(e) =>
                setStressInput((p) => ({ ...p, ambientTempC: Number(e.target.value) }))
              }
              className="w-full accent-[#22d3a6]"
            />
          </label>

          <label className="rounded-2xl border border-line bg-paper-2 p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-ink-2">Peak Gyro Tilt / Jerk</span>
              <span className="font-mono-tech text-ink">
                {stressInput.maxTiltDeg}° / {stressInput.tiltJerkDegS}°/s
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={28}
              step={0.2}
              value={stressInput.maxTiltDeg}
              onChange={(e) => {
                const tilt = Number(e.target.value);
                setStressInput((p) => ({
                  ...p,
                  maxTiltDeg: tilt,
                  tiltJerkDegS: Number((0.4 + Math.max(0, tilt - 2.0) * 0.7).toFixed(2)),
                  sustainedTiltSec: Number((tilt > 4 ? (tilt - 2.2) * 1.4 : tilt * 0.4).toFixed(1)),
                }));
              }}
              className="w-full accent-[#f5b942]"
            />
          </label>

          <label className="rounded-2xl border border-line bg-paper-2 p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-ink-2">Shock G-Force Peak</span>
              <span className="font-mono-tech text-ink">{stressInput.gForcePeak}G</span>
            </div>
            <input
              type="range"
              min={0.9}
              max={3.5}
              step={0.05}
              value={stressInput.gForcePeak}
              onChange={(e) =>
                setStressInput((p) => ({ ...p, gForcePeak: Number(e.target.value) }))
              }
              className="w-full accent-[#f5b942]"
            />
          </label>

          <label className="rounded-2xl border border-line bg-paper-2 p-3.5 flex items-center justify-between min-h-[48px]">
            <span className="text-xs text-ink-2">District</span>
            <select
              value={stressInput.district}
              onChange={(e) =>
                setStressInput((p) => ({
                  ...p,
                  district: e.target.value,
                }))
              }
              className="rounded-lg bg-ink/[0.04] px-2.5 py-2 font-mono-tech text-xs text-ink min-h-[36px]"
            >
              {["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich", "Bronx"].map((d) => (
                <option key={d} value={d} className="bg-paper-2">
                  {d === "Bronx" ? "Bronx (OOD)" : d}
                </option>
              ))}
            </select>
          </label>

          <div className="rounded-2xl border border-line bg-paper-2 p-3.5 flex items-center justify-between min-h-[48px]">
            <span className="text-xs text-ink-2">Active Thermal Vault</span>
            <button
              type="button"
              onClick={() =>
                setStressInput((p) => ({
                  ...p,
                  thermalVaultUpgrade: !p.thermalVaultUpgrade,
                }))
              }
              className={`rounded-lg px-3 py-2 font-mono-tech text-xs font-semibold cursor-pointer min-h-[36px] ${
                stressInput.thermalVaultUpgrade
                  ? "bg-ok/10 text-ok border border-ok/40"
                  : "bg-ink/[0.04] text-ink-2 border border-line"
              }`}
            >
              {stressInput.thermalVaultUpgrade ? "ENABLED" : "STANDARD"}
            </button>
          </div>
            </div>
          ) : null}

          <button
            type="button"
            data-testid="run-stress-test"
            disabled={runningStress}
            onClick={() => void runStressTest(stressInput)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-ink px-5 py-3 text-sm font-semibold text-white hover:bg-[#2b3438] transition disabled:opacity-60 cursor-pointer min-h-[48px]"
          >
            <RefreshCw className={`h-4 w-4 ${runningStress ? "animate-spin" : ""}`} />
            <span>{runningStress ? "Evaluating Ensemble..." : "Evaluate Runtime ML Gates"}</span>
          </button>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-line bg-paper-2 p-5 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-ok" />
              <span className="font-mono-tech text-xs text-ink-2">
                RUNTIME GATE VERDICT
              </span>
            </div>
            <span
              data-testid="stress-verdict"
              className={`rounded-lg border px-3 py-1 font-mono-tech text-xs font-bold ${decisionBadge(
                stressResult.overallGateDecision
              )}`}
            >
              {stressResult.overallGateDecision}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-ink/[0.04] p-3 min-w-0">
              <div className="text-xs text-ink-2">90% CQR Arrival</div>
              <div className="mt-1 font-display text-xl font-semibold text-ink">
                {stressResult.predictedArrivalTempC}°C
              </div>
              <div className="font-mono-tech text-xs text-ok">
                [{stressResult.conformalLowerTempC}°, {stressResult.conformalUpperTempC}°]
              </div>
            </div>

            <div className="rounded-xl bg-ink/[0.04] p-3 min-w-0">
              <div className="text-xs text-ink-2">Late SLA Risk</div>
              <div className="mt-1 font-display text-xl font-semibold text-ink">
                {(stressResult.delayRiskProbability * 100).toFixed(1)}%
              </div>
              <div className="font-mono-tech text-xs text-ink-2">
                raw RF {(stressResult.delayRiskRawRfProbability * 100).toFixed(1)}%
              </div>
            </div>

            <div className="rounded-xl bg-ink/[0.04] p-3 min-w-0">
              <div className="text-xs text-ink-2">IsoForest Score</div>
              <div className="mt-1 font-display text-xl font-semibold text-ink">
                {stressResult.anomalyScore.toFixed(3)}
              </div>
              <div
                className={`font-mono-tech text-xs ${
                  stressResult.isCustodyAnomaly ? "text-bad" : "text-ok"
                }`}
              >
                {stressResult.isCustodyAnomaly ? "ANOMALY" : "NOMINAL"}
              </div>
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowSubGates((v) => !v)}
              className="text-xs font-mono-tech text-ok hover:underline cursor-pointer min-h-[32px]"
            >
              {showSubGates
                ? "Hide 4 Runtime Gate Details"
                : `Inspect ${stressResult.runtimeGates.length} Runtime Sub-Gates`}
            </button>
          </div>

          {showSubGates ? (
            <div className="space-y-2">
              {stressResult.runtimeGates.map((rg) => (
                <div
                  key={rg.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-line bg-ink/[0.04] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="font-mono-tech text-xs text-ink font-medium">
                      {rg.name}
                    </div>
                    <div className="text-xs text-ink-2 break-words">{rg.detail}</div>
                  </div>
                  <span
                    className={`self-start sm:self-center shrink-0 rounded-lg border px-2 py-0.5 font-mono-tech text-xs font-semibold ${decisionBadge(
                      rg.status
                    )}`}
                  >
                    {rg.status}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
