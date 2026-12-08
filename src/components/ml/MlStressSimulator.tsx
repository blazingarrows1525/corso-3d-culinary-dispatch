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
    return "border-[#22d3a6]/45 bg-[#22d3a6]/15 text-[#3be8bc]";
  }
  if (status === "WARN") {
    return "border-[#f5b942]/45 bg-[#f5b942]/15 text-[#fbbf24]";
  }
  return "border-[#ef4444]/45 bg-[#ef4444]/15 text-[#f87171]";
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
      className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6 border border-[#ff6b2c]/25"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2
            id="stress-sim-heading"
            className="font-display text-2xl font-semibold text-[#f5f1e8] flex items-center gap-2"
          >
            <SlidersHorizontal className="h-5 w-5 text-[#ff6b2c]" />
            <span>Interactive Conformal, Kinematic &amp; OOD Stress-Test</span>
          </h2>
          <p className="mt-1 text-sm text-[#c8c4b8]">
            Perturb route distance, courier velocity, ambient cold, Thermal Vault, tilt/jerk/duration shocks, or test out-of-distribution zones (<code className="text-[#f5f1e8]">POST /api/ml/gates</code>).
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-2 text-xs font-medium text-[#f5f1e8] hover:bg-white/12 transition cursor-pointer min-h-[44px]"
            >
              <span>{preset.label}</span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] border ${decisionBadge(
                  preset.badge as "PASS" | "WARN" | "BLOCK"
                )}`}
              >
                {preset.badge}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-4 min-w-0">
          <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono-tech uppercase tracking-wider text-[#b7b3a8]">
                Active Stress Vector
              </span>
              <span className="font-mono-tech text-[#f5f1e8]">
                {stressInput.district} • {stressInput.distanceKm} km
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-tech text-[#c8c4b8]">
              <div>Target: {stressInput.targetTempC}°C</div>
              <div>Ambient: {stressInput.ambientTempC}°C</div>
              <div>Max Tilt: {stressInput.maxTiltDeg}°</div>
              <div>Shock: {stressInput.gForcePeak}G</div>
            </div>
            <button
              type="button"
              onClick={() => setShowSliders((v) => !v)}
              className="w-full rounded-xl border border-white/15 bg-white/6 px-4 py-2.5 text-xs font-medium text-[#f5f1e8] hover:bg-white/12 transition cursor-pointer min-h-[44px]"
            >
              {showSliders
                ? "Hide Manual Feature Sliders"
                : "Tune Manual Telemetry Sliders (9 Features)"}
            </button>
          </div>

          {showSliders ? (
            <div className="grid gap-4 sm:grid-cols-2 min-w-0">
          <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[#c8c4b8]">Target Temp</span>
              <span className="font-mono-tech text-[#f5f1e8]">{stressInput.targetTempC}°C</span>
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

          <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[#c8c4b8]">Route Distance</span>
              <span className="font-mono-tech text-[#f5f1e8]">{stressInput.distanceKm} km</span>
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

          <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[#c8c4b8]">Courier Speed</span>
              <span className="font-mono-tech text-[#f5f1e8]">{stressInput.courierSpeedKmh} km/h</span>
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

          <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[#c8c4b8]">Ambient Weather</span>
              <span className="font-mono-tech text-[#f5f1e8]">{stressInput.ambientTempC}°C</span>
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

          <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[#c8c4b8]">Peak Gyro Tilt / Jerk</span>
              <span className="font-mono-tech text-[#f5f1e8]">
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

          <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[#c8c4b8]">Shock G-Force Peak</span>
              <span className="font-mono-tech text-[#f5f1e8]">{stressInput.gForcePeak}G</span>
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

          <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 flex items-center justify-between min-h-[48px]">
            <span className="text-xs text-[#c8c4b8]">District</span>
            <select
              value={stressInput.district}
              onChange={(e) =>
                setStressInput((p) => ({
                  ...p,
                  district: e.target.value,
                }))
              }
              className="rounded-lg bg-white/10 px-2.5 py-2 font-mono-tech text-xs text-[#f5f1e8] min-h-[36px]"
            >
              {["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich", "Bronx"].map((d) => (
                <option key={d} value={d} className="bg-[#0d1017]">
                  {d === "Bronx" ? "Bronx (OOD)" : d}
                </option>
              ))}
            </select>
          </label>

          <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 flex items-center justify-between min-h-[48px]">
            <span className="text-xs text-[#c8c4b8]">Active Thermal Vault</span>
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
                  ? "bg-[#22d3a6]/20 text-[#3be8bc] border border-[#22d3a6]/40"
                  : "bg-white/10 text-[#c8c4b8] border border-white/15"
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
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#ff6b2c] px-5 py-3 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] transition disabled:opacity-60 cursor-pointer min-h-[48px]"
          >
            <RefreshCw className={`h-4 w-4 ${runningStress ? "animate-spin" : ""}`} />
            <span>{runningStress ? "Evaluating Ensemble..." : "Evaluate Runtime ML Gates"}</span>
          </button>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#0d1017] p-5 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#3be8bc]" />
              <span className="font-mono-tech text-xs text-[#c8c4b8]">
                RUNTIME GATE VERDICT
              </span>
            </div>
            <span
              data-testid="stress-verdict"
              className={`rounded-full border px-3 py-1 font-mono-tech text-xs font-bold ${decisionBadge(
                stressResult.overallGateDecision
              )}`}
            >
              {stressResult.overallGateDecision}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-white/5 p-3 min-w-0">
              <div className="text-[11px] text-[#b7b3a8]">90% CQR Arrival</div>
              <div className="mt-1 font-display text-xl font-semibold text-[#f5f1e8]">
                {stressResult.predictedArrivalTempC}°C
              </div>
              <div className="font-mono-tech text-[11px] text-[#3be8bc]">
                [{stressResult.conformalLowerTempC}°, {stressResult.conformalUpperTempC}°]
              </div>
            </div>

            <div className="rounded-xl bg-white/5 p-3 min-w-0">
              <div className="text-[11px] text-[#b7b3a8]">Late SLA Risk</div>
              <div className="mt-1 font-display text-xl font-semibold text-[#f5f1e8]">
                {(stressResult.delayRiskProbability * 100).toFixed(1)}%
              </div>
              <div className="font-mono-tech text-[10px] text-[#c8c4b8]">
                raw RF {(stressResult.delayRiskRawRfProbability * 100).toFixed(1)}%
              </div>
            </div>

            <div className="rounded-xl bg-white/5 p-3 min-w-0">
              <div className="text-[11px] text-[#b7b3a8]">IsoForest Score</div>
              <div className="mt-1 font-display text-xl font-semibold text-[#f5f1e8]">
                {stressResult.anomalyScore.toFixed(3)}
              </div>
              <div
                className={`font-mono-tech text-[10px] ${
                  stressResult.isCustodyAnomaly ? "text-[#f87171]" : "text-[#3be8bc]"
                }`}
              >
                {stressResult.isCustodyAnomaly ? "ANOMALY" : "NOMINAL"}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {stressResult.runtimeGates.map((rg) => (
              <div
                key={rg.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="font-mono-tech text-[11px] text-[#f5f1e8] font-medium">
                    {rg.name}
                  </div>
                  <div className="text-xs text-[#c8c4b8] break-words">{rg.detail}</div>
                </div>
                <span
                  className={`self-start sm:self-center shrink-0 rounded-full border px-2 py-0.5 font-mono-tech text-[10px] font-semibold ${decisionBadge(
                    rg.status
                  )}`}
                >
                  {rg.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
