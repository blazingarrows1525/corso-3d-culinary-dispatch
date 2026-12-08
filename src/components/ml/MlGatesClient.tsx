"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Activity,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";

export interface PromotionGate {
  id: string;
  name: string;
  passed: boolean;
  threshold: string;
  observed: string;
}

export interface CalibrationBin {
  binMid: number;
  confidence: number;
  empiricalRate: number;
  count: number;
}

export interface ImportanceItem {
  feature: string;
  importance: number;
}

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

export interface ScoredOrderView extends MlInferenceView {
  orderId: string;
  restaurantName: string;
  district: string;
  status: string;
  targetTempC: number;
  observedTempC: number;
  distanceKm: number;
}

export interface MlGatesSnapshotData {
  modelVersion: string;
  trainedAt: string;
  promotionStatus: string;
  artifactSha256: string;
  runtimeIntegrityOk: boolean;
  runtimeTag: string;
  datasetSamples: number;
  trainSamples: number;
  calibrationSamples: number;
  holdoutSamples: number;
  gates: PromotionGate[];
  metrics: {
    thermal: {
      cvR2Mean: number;
      cvMaeMeanC: number;
      holdoutR2: number;
      holdoutMaeC: number;
      holdoutRmseC: number;
      newtonPriorRmseC: number;
      dummyRmseC: number;
      rmseReductionPct: number;
      rmseReductionVsPriorPct: number;
      conformalNominalCoveragePct: number;
      conformalEmpiricalCoveragePct: number;
      conformalMeanWidthC: number;
      conformalCqrMarginC: number;
      hotMaeC: number;
      coldMaeC: number;
      districtMaeC: Record<string, number>;
      permutationImportance: ImportanceItem[];
    };
    delay: {
      cvRocAucMean: number;
      holdoutRocAuc: number;
      dummyRocAuc: number;
      f1Score: number;
      brierScore: number;
      ece: number;
      confusionMatrix: number[][];
      calibrationCurve: CalibrationBin[];
    };
    anomaly: {
      rocAuc: number;
      precision: number;
      recall: number;
      falsePositiveRate: number;
    };
    psiFeatures: Record<string, number>;
  };
  liveOrderScores: ScoredOrderView[];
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

function decisionBadge(status: "PASS" | "WARN" | "BLOCK") {
  if (status === "PASS") {
    return "border-[#22d3a6]/45 bg-[#22d3a6]/15 text-[#3be8bc]";
  }
  if (status === "WARN") {
    return "border-[#f5b942]/45 bg-[#f5b942]/15 text-[#fbbf24]";
  }
  return "border-[#ef4444]/45 bg-[#ef4444]/15 text-[#f87171]";
}

export function MlGatesClient({
  initialData,
  initialStress,
}: {
  initialData: MlGatesSnapshotData;
  initialStress: MlInferenceView;
}) {
  const [data] = useState<MlGatesSnapshotData>(initialData);
  const [stressInput, setStressInput] = useState<StressInput>(DEFAULT_STRESS);
  const [stressResult, setStressResult] = useState<MlInferenceView>(initialStress);
  const [runningStress, setRunningStress] = useState(false);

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

  const passedCount = data.gates.filter((g) => g.passed).length;
  const maxImportance = Math.max(
    0.001,
    ...data.metrics.thermal.permutationImportance.map((i) => i.importance)
  );
  const cm = data.metrics.delay.confusionMatrix;
  const districtEntries = Object.entries(data.metrics.thermal.districtMaeC);
  const districtSpread =
    Math.max(...districtEntries.map(([, v]) => v)) -
    Math.min(...districtEntries.map(([, v]) => v));

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      {/* Header Banner */}
      <section className="glass-panel rounded-3xl p-6 sm:p-8 relative overflow-hidden">
        <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#22d3a6]/12 blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="min-w-0 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/10 px-3 py-1 font-mono-tech text-[11px] uppercase tracking-widest text-[#3be8bc]">
              <BrainCircuit className="h-3.5 w-3.5" />
              <span>GroupKFold • Split CQR • Monotonic HistGB Pipeline</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f1e8]">
              ML Quality Gates &amp; Conformal Telemetry Observatory
            </h1>
            <p className="text-sm text-[#c8c4b8] max-w-3xl">
              Physics-regularized dispatch models combining an analytical Newton Cooling Prior with{" "}
              <code className="text-[#f5f1e8]">HistGradientBoostingRegressor</code> (<code className="text-[#f5f1e8]">monotonic_cst</code> + 90% Split CQR),{" "}
              <code className="text-[#f5f1e8]">GroupKFold</code> Platt-calibrated{" "}
              <code className="text-[#f5f1e8]">RandomForestClassifier</code>, and kinematic time-series{" "}
              <code className="text-[#f5f1e8]">IsolationForest</code>.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3 shrink-0 min-w-0">
            <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0">
              <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#b7b3a8]">
                Promotion Gates
              </div>
              <div className="mt-1 flex items-center gap-2 font-display text-2xl font-semibold text-[#3be8bc]">
                <span>
                  {passedCount}/{data.gates.length}
                </span>
                <ShieldCheck className="h-5 w-5" />
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0">
              <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#b7b3a8]">
                90% CQR Coverage
              </div>
              <div className="mt-1 font-mono-tech text-lg font-semibold text-[#f5f1e8]">
                {data.metrics.thermal.conformalEmpiricalCoveragePct}%
              </div>
              <div className="text-[11px] text-[#b7b3a8]">
                width {data.metrics.thermal.conformalMeanWidthC}°C • {data.holdoutSamples} holdout
              </div>
            </div>
            <div className="col-span-2 rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#b7b3a8]">
                  {data.modelVersion} • Canonical SHA-256
                </span>
                <span className="rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/12 px-2 py-0.5 font-mono-tech text-[10px] text-[#3be8bc]">
                  {data.runtimeIntegrityOk ? "VERIFIED" : "TAMPERED"}
                </span>
              </div>
              <div className="mt-1 font-mono-tech text-[11px] text-[#c8c4b8] truncate">
                {data.artifactSha256}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7 Blocking ML Promotion Gates */}
      <section aria-labelledby="promotion-gates-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="promotion-gates-heading"
            className="font-display text-xl font-semibold text-[#f5f1e8] flex items-center gap-2"
          >
            <CheckCircle2 className="h-5 w-5 text-[#3be8bc]" />
            <span>{data.gates.length} Pre-Deploy Statistical, Conformal &amp; Behavioral Gates</span>
          </h2>
          <span className="font-mono-tech text-xs text-[#3be8bc]">
            STATUS: {data.promotionStatus}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.gates.map((gate) => (
            <article
              key={gate.id}
              data-testid={`gate-${gate.id}`}
              className="glass-panel rounded-2xl p-5 min-w-0 border border-white/10 hover:border-[#22d3a6]/35 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono-tech text-[11px] text-[#ff8652] break-all">
                  {gate.id}
                </span>
                <span
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold ${
                    gate.passed
                      ? "border-[#22d3a6]/45 bg-[#22d3a6]/15 text-[#3be8bc]"
                      : "border-[#ef4444]/45 bg-[#ef4444]/15 text-[#f87171]"
                  }`}
                >
                  {gate.passed ? "PASS" : "FAIL"}
                </span>
              </div>
              <h3 className="mt-2 font-display text-base font-semibold text-[#f5f1e8]">
                {gate.name}
              </h3>
              <p className="mt-2 font-mono-tech text-xs text-[#3be8bc] break-words">
                Observed: {gate.observed}
              </p>
              <p className="mt-1.5 text-xs text-[#b7b3a8]">Threshold: {gate.threshold}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Interactive Runtime Gate Stress-Test Simulator */}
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
          {/* Controls */}
          <div className="lg:col-span-6 grid gap-4 sm:grid-cols-2 min-w-0">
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

            <div className="sm:col-span-2">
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
          </div>

          {/* Live Runtime Output */}
          <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#0d1017] p-5 space-y-4 min-w-0">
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

      {/* Deep Statistical & Conformal Visualizations Grid */}
      <section className="grid gap-6 lg:grid-cols-2">
        {/* 1. SVG Platt Calibration Curve */}
        <article className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8] flex items-center gap-2">
                <Gauge className="h-4 w-4 text-[#3be8bc]" />
                <span>Platt Sigmoid Calibration Reliability</span>
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                ECE = {data.metrics.delay.ece} (limit &lt;= 0.05) • Brier = {data.metrics.delay.brierScore}
              </p>
            </div>
            <span className="font-mono-tech text-xs text-[#3be8bc]">
              AUC {data.metrics.delay.holdoutRocAuc} vs Dummy {data.metrics.delay.dummyRocAuc}
            </span>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0b0d13] p-4">
            <svg viewBox="0 0 360 220" className="w-full h-52 overflow-visible" role="img" aria-label="Platt Calibration Curve">
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const x = 44 + t * 290;
                const y = 190 - t * 165;
                return (
                  <g key={t}>
                    <line x1={44} y1={y} x2={334} y2={y} stroke="rgba(255,255,255,0.08)" />
                    <line x1={x} y1={25} x2={x} y2={190} stroke="rgba(255,255,255,0.08)" />
                    <text
                      x={36}
                      y={y + 4}
                      textAnchor="end"
                      fill="#c8c4b8"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {t.toFixed(2)}
                    </text>
                  </g>
                );
              })}
              <line
                x1={44}
                y1={190}
                x2={334}
                y2={25}
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="5 4"
                strokeWidth="1.5"
              />
              <polyline
                fill="none"
                stroke="#22d3a6"
                strokeWidth="2.5"
                points={data.metrics.delay.calibrationCurve
                  .map((b) => `${44 + b.confidence * 290},${190 - b.empiricalRate * 165}`)
                  .join(" ")}
              />
              {data.metrics.delay.calibrationCurve.map((b) => (
                <circle
                  key={b.binMid}
                  cx={44 + b.confidence * 290}
                  cy={190 - b.empiricalRate * 165}
                  r={Math.min(7, Math.max(3, Math.sqrt(b.count) * 0.45))}
                  fill="#ff6b2c"
                  stroke="#08090c"
                  strokeWidth="1.5"
                />
              ))}
              <text x={189} y={214} textAnchor="middle" fill="#c8c4b8" fontSize="10">
                Predicted Late-SLA Probability (Out-of-Group Platt)
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#b7b3a8]">TN / FP</div>
              <div className="font-mono-tech text-sm text-[#f5f1e8]">
                {cm[0]?.[0] ?? 0} / {cm[0]?.[1] ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#b7b3a8]">FN / TP</div>
              <div className="font-mono-tech text-sm text-[#f5f1e8]">
                {cm[1]?.[0] ?? 0} / {cm[1]?.[1] ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#b7b3a8]">SLA F1</div>
              <div className="font-mono-tech text-sm text-[#3be8bc]">
                {data.metrics.delay.f1Score}
              </div>
            </div>
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#b7b3a8]">IsoForest AUC</div>
              <div className="font-mono-tech text-sm text-[#fbbf24]">
                {data.metrics.anomaly.rocAuc}
              </div>
            </div>
          </div>
        </article>

        {/* 2. Residual Permutation Importance & Newton Prior */}
        <article className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8] flex items-center gap-2">
                <Flame className="h-4 w-4 text-[#ff6b2c]" />
                <span>Monotonic Residual Importance</span>
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                Holdout MAE {data.metrics.thermal.holdoutMaeC}°C • -{data.metrics.thermal.rmseReductionVsPriorPct}% vs Newton Prior ({data.metrics.thermal.newtonPriorRmseC}°C RMSE)
              </p>
            </div>
            <span className="font-mono-tech text-xs text-[#3be8bc]">
              R² {data.metrics.thermal.holdoutR2}
            </span>
          </div>

          <div className="space-y-2.5">
            {data.metrics.thermal.permutationImportance.slice(0, 8).map((item) => {
              const pct = Math.max(2, (item.importance / maxImportance) * 100);
              return (
                <div key={item.feature} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono-tech text-[#f5f1e8]">{item.feature}</span>
                    <span className="font-mono-tech text-[#c8c4b8]">
                      {item.importance.toFixed(4)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#ff6b2c] to-[#f5b942]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </article>

        {/* 3. PSI Drift Telemetry */}
        <article className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8] flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#3be8bc]" />
                <span>Population Stability Index (Unseen Cohorts)</span>
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                Threshold: PSI &lt; 0.12 across telemetry and kinematic features
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {Object.entries(data.metrics.psiFeatures).map(([feat, psi]) => {
              const pct = Math.min(100, Math.max(4, (psi / 0.12) * 100));
              return (
                <div key={feat} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono-tech text-[#f5f1e8]">{feat}</span>
                    <span className="font-mono-tech text-[#3be8bc]">
                      PSI {psi.toFixed(5)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#22d3a6]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </article>

        {/* 4. Conformal Coverage & Subgroup Parity */}
        <article className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8] flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#fbbf24]" />
                <span>90% CQR Envelope &amp; District MAE Parity</span>
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                Spread: {districtSpread.toFixed(4)}°C (&lt;= 0.35°C) • Empirical CQR: {data.metrics.thermal.conformalEmpiricalCoveragePct}% (target 87–93%)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {districtEntries.map(([dist, mae]) => (
              <div
                key={dist}
                className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0"
              >
                <div className="text-xs text-[#b7b3a8]">{dist}</div>
                <div className="mt-1 font-mono-tech text-lg font-semibold text-[#f5f1e8]">
                  {mae.toFixed(3)}°C
                </div>
                <div className="text-[10px] text-[#3be8bc]">GroupKFold MAE</div>
              </div>
            ))}
            <div className="rounded-2xl border border-[#ff6b2c]/25 bg-[#ff6b2c]/8 p-3.5 min-w-0">
              <div className="text-xs text-[#c8c4b8]">Hot vs Cryo MAE</div>
              <div className="mt-1 font-mono-tech text-sm font-semibold text-[#f5f1e8]">
                {data.metrics.thermal.hotMaeC}°C / {data.metrics.thermal.coldMaeC}°C
              </div>
              <div className="text-[10px] text-[#3be8bc]">CQR q_hat={data.metrics.thermal.conformalCqrMarginC}°C</div>
            </div>
          </div>
        </article>
      </section>

      {/* Live Scored Active Orders */}
      <section className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
              Live Database Orders Scored by Runtime ML Gates
            </h2>
            <p className="text-xs text-[#c8c4b8]">
              Real Postgres/SQLite dispatch telemetry time-series scored on SSR by {data.modelVersion}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 font-mono-tech text-[11px] uppercase text-[#b7b3a8]">
                <th className="py-3 pr-4">Order</th>
                <th className="py-3 pr-4">Kitchen / District</th>
                <th className="py-3 pr-4">Obs vs 90% CQR Band</th>
                <th className="py-3 pr-4">Late SLA Risk</th>
                <th className="py-3 pr-4">IsoForest Score</th>
                <th className="py-3">Gate Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {data.liveOrderScores.map((o) => (
                <tr key={o.orderId} className="hover:bg-white/[0.03]">
                  <td className="py-3 pr-4 font-mono-tech whitespace-nowrap">
                    <Link
                      href={`/orders/${o.orderId}`}
                      className="text-[#ff8652] hover:underline font-semibold"
                    >
                      {o.orderId}
                    </Link>
                    <div className="text-[10px] text-[#b7b3a8]">{o.status}</div>
                  </td>
                  <td className="py-3 pr-4">
                    <div className="font-medium text-[#f5f1e8]">{o.restaurantName}</div>
                    <div className="text-[11px] text-[#b7b3a8]">
                      {o.district} • {o.distanceKm} km
                    </div>
                  </td>
                  <td className="py-3 pr-4 font-mono-tech whitespace-nowrap">
                    <span className="text-[#b7b3a8]">{o.targetTempC}°C</span> →{" "}
                    <span className="text-[#f5f1e8]">{o.observedTempC}°C</span>{" "}
                    <span className="text-[#3be8bc]">
                      ({o.predictedArrivalTempC}° [{o.conformalLowerTempC}°, {o.conformalUpperTempC}°])
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono-tech text-[#f5f1e8]">
                    {(o.delayRiskProbability * 100).toFixed(1)}%
                  </td>
                  <td className="py-3 pr-4 font-mono-tech text-[#f5f1e8]">
                    {o.anomalyScore.toFixed(4)}
                  </td>
                  <td className="py-3">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold ${decisionBadge(
                        o.overallGateDecision
                      )}`}
                    >
                      {o.overallGateDecision}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
