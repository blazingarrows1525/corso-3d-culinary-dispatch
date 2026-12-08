"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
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

interface PromotionGate {
  id: string;
  name: string;
  passed: boolean;
  threshold: string;
  observed: string;
}

interface CalibrationBin {
  binMid: number;
  confidence: number;
  empiricalRate: number;
  count: number;
}

interface ImportanceItem {
  feature: string;
  importance: number;
}

interface RuntimeGateCheck {
  id: string;
  name: string;
  status: "PASS" | "WARN" | "BLOCK";
  detail: string;
}

interface MlInferenceResult {
  predictedArrivalTempC: number;
  predictedThermalDriftC: number;
  delayRiskProbability: number;
  delayRiskRawRfProbability: number;
  anomalyScore: number;
  isCustodyAnomaly: boolean;
  artifactVerified: boolean;
  runtimeGates: RuntimeGateCheck[];
  overallGateDecision: "PASS" | "WARN" | "BLOCK";
}

interface ScoredOrder extends MlInferenceResult {
  orderId: string;
  restaurantName: string;
  district: string;
  status: string;
  targetTempC: number;
  observedTempC: number;
  distanceKm: number;
}

interface MlGatesResponse {
  modelVersion: string;
  trainedAt: string;
  promotionStatus: string;
  artifactSha256: string;
  runtimeIntegrityOk: boolean;
  runtimeTag: string;
  datasetSamples: number;
  trainSamples: number;
  holdoutSamples: number;
  gates: PromotionGate[];
  metrics: {
    thermal: {
      cvR2Mean: number;
      holdoutR2: number;
      holdoutMaeC: number;
      holdoutRmseC: number;
      dummyRmseC: number;
      rmseReductionPct: number;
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
  liveOrderScores: ScoredOrder[];
}

interface StressInput {
  targetTempC: number;
  distanceKm: number;
  courierSpeedKmh: number;
  ambientTempC: number;
  thermalVaultUpgrade: boolean;
  prepWaitMin: number;
  maxTiltDeg: number;
  gForcePeak: number;
  district: "Flatiron" | "SoHo" | "Tribeca" | "Chelsea" | "Greenwich";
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
      district: "Tribeca",
    },
  },
  {
    label: "Severe Gridlock SLA",
    badge: "BLOCK",
    input: {
      targetTempC: 62,
      distanceKm: 7.2,
      courierSpeedKmh: 7.5,
      ambientTempC: -2,
      thermalVaultUpgrade: false,
      prepWaitMin: 22,
      maxTiltDeg: 3.1,
      gForcePeak: 1.15,
      district: "Chelsea",
    },
  },
];

function decisionBadge(status: "PASS" | "WARN" | "BLOCK") {
  if (status === "PASS") {
    return "border-[#22d3a6]/40 bg-[#22d3a6]/12 text-[#22d3a6]";
  }
  if (status === "WARN") {
    return "border-[#f5b942]/40 bg-[#f5b942]/12 text-[#f5b942]";
  }
  return "border-[#ef4444]/40 bg-[#ef4444]/12 text-[#ef4444]";
}

export default function MlGatesPage() {
  const [data, setData] = useState<MlGatesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stressInput, setStressInput] = useState<StressInput>(DEFAULT_STRESS);
  const [stressResult, setStressResult] = useState<MlInferenceResult | null>(null);
  const [runningStress, setRunningStress] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/ml/gates");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as MlGatesResponse;
        if (!active) return;
        setData(json);

        // Initial stress score
        const sRes = await fetch("/api/ml/gates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(DEFAULT_STRESS),
        });
        if (sRes.ok) {
          const sJson = (await sRes.json()) as { inference: MlInferenceResult };
          if (active) setStressResult(sJson.inference);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load ML Gates");
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function runStressTest(nextInput: StressInput) {
    setRunningStress(true);
    try {
      const res = await fetch("/api/ml/gates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextInput),
      });
      if (res.ok) {
        const json = (await res.json()) as { inference: MlInferenceResult };
        setStressResult(json.inference);
      }
    } finally {
      setRunningStress(false);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="glass-panel rounded-3xl p-8 border border-[#ef4444]/40 text-center">
          <AlertTriangle className="h-8 w-8 text-[#ef4444] mx-auto mb-3" />
          <h1 className="font-display text-2xl text-[#f5f1e8]">
            ML Gates Observatory Unavailable
          </h1>
          <p className="mt-2 text-sm text-[#b7b3a8]">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 space-y-6">
        <div className="glass-panel rounded-3xl p-8 animate-pulse">
          <div className="h-6 w-64 rounded bg-white/10" />
          <div className="mt-4 h-4 w-96 max-w-full rounded bg-white/5" />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="glass-panel rounded-2xl p-5 h-32 animate-pulse" />
          ))}
        </div>
      </div>
    );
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
            <div className="inline-flex items-center gap-2 rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/10 px-3 py-1 font-mono-tech text-[11px] uppercase tracking-widest text-[#22d3a6]">
              <BrainCircuit className="h-3.5 w-3.5" />
              <span>scikit-learn Production ML Gate Pipeline</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f1e8]">
              ML Quality Gates &amp; Telemetry Observatory
            </h1>
            <p className="text-sm text-[#b7b3a8] max-w-3xl">
              Trained offline in Python (<code className="text-[#f5f1e8]">GradientBoostingRegressor</code>,{" "}
              <code className="text-[#f5f1e8]">RandomForestClassifier</code> + Platt calibrator,{" "}
              <code className="text-[#f5f1e8]">IsolationForest</code>), promoted through 6 blocking statistical &amp; behavioral gates, and executed deterministically at runtime in TypeScript.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3 shrink-0 min-w-0">
            <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0">
              <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#8e8b82]">
                Promotion Gates
              </div>
              <div className="mt-1 flex items-center gap-2 font-display text-2xl font-semibold text-[#22d3a6]">
                <span>
                  {passedCount}/{data.gates.length}
                </span>
                <ShieldCheck className="h-5 w-5" />
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0">
              <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#8e8b82]">
                Dataset Split
              </div>
              <div className="mt-1 font-mono-tech text-lg font-semibold text-[#f5f1e8]">
                {data.trainSamples}/{data.holdoutSamples}
              </div>
              <div className="text-[11px] text-[#8e8b82]">{data.datasetSamples} total runs</div>
            </div>
            <div className="col-span-2 rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#8e8b82]">
                  {data.modelVersion} • SHA-256 Artifact
                </span>
                <span className="rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/12 px-2 py-0.5 font-mono-tech text-[10px] text-[#22d3a6]">
                  {data.runtimeIntegrityOk ? "VERIFIED" : "TAMPERED"}
                </span>
              </div>
              <div className="mt-1 font-mono-tech text-[11px] text-[#b7b3a8] truncate">
                {data.artifactSha256}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6 Blocking ML Promotion Gates */}
      <section aria-labelledby="promotion-gates-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="promotion-gates-heading"
            className="font-display text-xl font-semibold text-[#f5f1e8] flex items-center gap-2"
          >
            <CheckCircle2 className="h-5 w-5 text-[#22d3a6]" />
            <span>6 Pre-Deploy Statistical &amp; Behavioral Promotion Gates</span>
          </h2>
          <span className="font-mono-tech text-xs text-[#22d3a6]">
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
                <span className="font-mono-tech text-[11px] text-[#ff6b2c] break-all">
                  {gate.id}
                </span>
                <span
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold ${
                    gate.passed
                      ? "border-[#22d3a6]/40 bg-[#22d3a6]/15 text-[#22d3a6]"
                      : "border-[#ef4444]/40 bg-[#ef4444]/15 text-[#ef4444]"
                  }`}
                >
                  {gate.passed ? "PASS" : "FAIL"}
                </span>
              </div>
              <h3 className="mt-2 font-display text-base font-semibold text-[#f5f1e8]">
                {gate.name}
              </h3>
              <p className="mt-2 font-mono-tech text-xs text-[#22d3a6] break-words">
                Observed: {gate.observed}
              </p>
              <p className="mt-1.5 text-xs text-[#8e8b82]">
                Threshold: {gate.threshold}
              </p>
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
              <span>Interactive Runtime Gate &amp; Adversarial Stress-Test</span>
            </h2>
            <p className="mt-1 text-sm text-[#b7b3a8]">
              Perturb dispatch distance, courier velocity, ambient cold, Thermal Vault shielding, tilt/G-force shocks to test live TypeScript ensemble inference (<code className="text-[#f5f1e8]">POST /api/ml/gates</code>).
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-2 text-xs font-medium text-[#f5f1e8] hover:bg-white/12 transition cursor-pointer min-h-[40px]"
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
                <span className="text-[#b7b3a8]">Target Temp</span>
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
                <span className="text-[#b7b3a8]">Route Distance</span>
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
                <span className="text-[#b7b3a8]">Courier Speed</span>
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
                <span className="text-[#b7b3a8]">Ambient Weather</span>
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
                <span className="text-[#b7b3a8]">Peak Gyro Tilt</span>
                <span className="font-mono-tech text-[#f5f1e8]">{stressInput.maxTiltDeg}°</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={28}
                step={0.2}
                value={stressInput.maxTiltDeg}
                onChange={(e) =>
                  setStressInput((p) => ({ ...p, maxTiltDeg: Number(e.target.value) }))
                }
                className="w-full accent-[#f5b942]"
              />
            </label>

            <label className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-[#b7b3a8]">Shock G-Force Peak</span>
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

            <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 flex items-center justify-between">
              <span className="text-xs text-[#b7b3a8]">District</span>
              <select
                value={stressInput.district}
                onChange={(e) =>
                  setStressInput((p) => ({
                    ...p,
                    district: e.target.value as StressInput["district"],
                  }))
                }
                className="rounded-lg bg-white/10 px-2.5 py-1.5 font-mono-tech text-xs text-[#f5f1e8]"
              >
                {["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich"].map((d) => (
                  <option key={d} value={d} className="bg-[#0d1017]">
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 flex items-center justify-between">
              <span className="text-xs text-[#b7b3a8]">Active Thermal Vault</span>
              <button
                type="button"
                onClick={() =>
                  setStressInput((p) => ({
                    ...p,
                    thermalVaultUpgrade: !p.thermalVaultUpgrade,
                  }))
                }
                className={`rounded-lg px-3 py-1.5 font-mono-tech text-xs font-semibold cursor-pointer ${
                  stressInput.thermalVaultUpgrade
                    ? "bg-[#22d3a6]/20 text-[#22d3a6] border border-[#22d3a6]/40"
                    : "bg-white/10 text-[#8e8b82] border border-white/10"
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
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#ff6b2c] px-5 py-3 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] transition disabled:opacity-60 cursor-pointer min-h-[46px]"
              >
                <RefreshCw className={`h-4 w-4 ${runningStress ? "animate-spin" : ""}`} />
                <span>{runningStress ? "Evaluating Ensemble..." : "Evaluate Runtime ML Gates"}</span>
              </button>
            </div>
          </div>

          {/* Live Runtime Output */}
          <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#0d1017] p-5 space-y-4 min-w-0">
            {stressResult && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-[#22d3a6]" />
                    <span className="font-mono-tech text-xs text-[#b7b3a8]">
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

                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-white/5 p-3 min-w-0">
                    <div className="text-[11px] text-[#8e8b82]">Predicted Arrival</div>
                    <div className="mt-1 font-display text-xl font-semibold text-[#f5f1e8]">
                      {stressResult.predictedArrivalTempC}°C
                    </div>
                    <div className="font-mono-tech text-[11px] text-[#ff6b2c]">
                      Δ {stressResult.predictedThermalDriftC}°C drift
                    </div>
                  </div>

                  <div className="rounded-xl bg-white/5 p-3 min-w-0">
                    <div className="text-[11px] text-[#8e8b82]">Late SLA Risk</div>
                    <div className="mt-1 font-display text-xl font-semibold text-[#f5f1e8]">
                      {(stressResult.delayRiskProbability * 100).toFixed(1)}%
                    </div>
                    <div className="font-mono-tech text-[10px] text-[#8e8b82]">
                      raw RF {(stressResult.delayRiskRawRfProbability * 100).toFixed(1)}%
                    </div>
                  </div>

                  <div className="rounded-xl bg-white/5 p-3 min-w-0">
                    <div className="text-[11px] text-[#8e8b82]">IsoForest Score</div>
                    <div className="mt-1 font-display text-xl font-semibold text-[#f5f1e8]">
                      {stressResult.anomalyScore.toFixed(3)}
                    </div>
                    <div
                      className={`font-mono-tech text-[10px] ${
                        stressResult.isCustodyAnomaly ? "text-[#ef4444]" : "text-[#22d3a6]"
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
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-mono-tech text-[11px] text-[#f5f1e8] font-medium">
                          {rg.name}
                        </div>
                        <div className="text-xs text-[#8e8b82] break-words">{rg.detail}</div>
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
              </>
            )}
          </div>
        </div>
      </section>

      {/* Deep Statistical Visualizations Grid */}
      <section className="grid gap-6 lg:grid-cols-2">
        {/* 1. SVG Platt Calibration Curve */}
        <article className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8] flex items-center gap-2">
                <Gauge className="h-4 w-4 text-[#22d3a6]" />
                <span>Platt Sigmoid Calibration Curve</span>
              </h3>
              <p className="text-xs text-[#8e8b82]">
                ECE = {data.metrics.delay.ece} (limit &lt;= 0.05) • Brier = {data.metrics.delay.brierScore}
              </p>
            </div>
            <span className="font-mono-tech text-xs text-[#22d3a6]">
              AUC {data.metrics.delay.holdoutRocAuc} vs Dummy {data.metrics.delay.dummyRocAuc}
            </span>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0b0d13] p-4">
            <svg viewBox="0 0 360 220" className="w-full h-52 overflow-visible">
              {/* Grid lines */}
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
                      fill="#8e8b82"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {t.toFixed(2)}
                    </text>
                  </g>
                );
              })}
              {/* Perfect calibration diagonal */}
              <line
                x1={44}
                y1={190}
                x2={334}
                y2={25}
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="5 4"
                strokeWidth="1.5"
              />
              {/* Empirical curve */}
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
              <text x={189} y={214} textAnchor="middle" fill="#b7b3a8" fontSize="10">
                Predicted Late-SLA Probability (Platt Calibrated)
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#8e8b82]">TN / FP</div>
              <div className="font-mono-tech text-sm text-[#f5f1e8]">
                {cm[0]?.[0] ?? 0} / {cm[0]?.[1] ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#8e8b82]">FN / TP</div>
              <div className="font-mono-tech text-sm text-[#f5f1e8]">
                {cm[1]?.[0] ?? 0} / {cm[1]?.[1] ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#8e8b82]">SLA F1</div>
              <div className="font-mono-tech text-sm text-[#22d3a6]">
                {data.metrics.delay.f1Score}
              </div>
            </div>
            <div className="rounded-xl bg-white/5 p-2.5">
              <div className="text-[10px] text-[#8e8b82]">IsoForest AUC</div>
              <div className="font-mono-tech text-sm text-[#f5b942]">
                {data.metrics.anomaly.rocAuc}
              </div>
            </div>
          </div>
        </article>

        {/* 2. Permutation Feature Importance */}
        <article className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8] flex items-center gap-2">
                <Flame className="h-4 w-4 text-[#ff6b2c]" />
                <span>Thermal GBDT Permutation Importance</span>
              </h3>
              <p className="text-xs text-[#8e8b82]">
                Holdout MAE {data.metrics.thermal.holdoutMaeC}°C • -{data.metrics.thermal.rmseReductionPct}% RMSE vs Dummy ({data.metrics.thermal.dummyRmseC}°C)
              </p>
            </div>
            <span className="font-mono-tech text-xs text-[#22d3a6]">
              R² {data.metrics.thermal.holdoutR2}
            </span>
          </div>

          <div className="space-y-2.5">
            {data.metrics.thermal.permutationImportance.map((item) => {
              const pct = Math.max(2, (item.importance / maxImportance) * 100);
              return (
                <div key={item.feature} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono-tech text-[#f5f1e8]">{item.feature}</span>
                    <span className="font-mono-tech text-[#b7b3a8]">
                      {item.importance.toFixed(4)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/8 overflow-hidden">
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
                <Activity className="h-4 w-4 text-[#22d3a6]" />
                <span>Population Stability Index (PSI Drift)</span>
              </h3>
              <p className="text-xs text-[#8e8b82]">
                Threshold: PSI &lt; 0.10 across all continuous telemetry distributions
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {Object.entries(data.metrics.psiFeatures).map(([feat, psi]) => {
              const pct = Math.min(100, Math.max(4, (psi / 0.1) * 100));
              return (
                <div key={feat} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono-tech text-[#f5f1e8]">{feat}</span>
                    <span className="font-mono-tech text-[#22d3a6]">
                      PSI {psi.toFixed(5)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/8 overflow-hidden">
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

        {/* 4. Subgroup Fairness & Thermal Parity */}
        <article className="glass-panel rounded-3xl p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8] flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#f5b942]" />
                <span>District &amp; Hot/Cold Fairness Parity</span>
              </h3>
              <p className="text-xs text-[#8e8b82]">
                Cross-district MAE spread: {districtSpread.toFixed(4)}°C (bound &lt;= 0.35°C)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {districtEntries.map(([dist, mae]) => (
              <div
                key={dist}
                className="rounded-2xl border border-white/10 bg-[#0d1017] p-3.5 min-w-0"
              >
                <div className="text-xs text-[#8e8b82]">{dist}</div>
                <div className="mt-1 font-mono-tech text-lg font-semibold text-[#f5f1e8]">
                  {mae.toFixed(3)}°C
                </div>
                <div className="text-[10px] text-[#22d3a6]">MAE Holdout</div>
              </div>
            ))}
            <div className="rounded-2xl border border-[#ff6b2c]/25 bg-[#ff6b2c]/8 p-3.5 min-w-0">
              <div className="text-xs text-[#b7b3a8]">Hot vs Cryo MAE</div>
              <div className="mt-1 font-mono-tech text-sm font-semibold text-[#f5f1e8]">
                {data.metrics.thermal.hotMaeC}°C / {data.metrics.thermal.coldMaeC}°C
              </div>
              <div className="text-[10px] text-[#22d3a6]">Parity Verified</div>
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
            <p className="text-xs text-[#8e8b82]">
              Real SQLite dispatch orders scored on request by our exact TypeScript GBDT, Platt RF &amp; IsolationForest ensembles
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 font-mono-tech text-[11px] uppercase text-[#8e8b82]">
                <th className="py-3 pr-4">Order</th>
                <th className="py-3 pr-4">Kitchen / District</th>
                <th className="py-3 pr-4">Target vs Obs vs Pred</th>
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
                      className="text-[#ff6b2c] hover:underline font-semibold"
                    >
                      {o.orderId}
                    </Link>
                    <div className="text-[10px] text-[#8e8b82]">{o.status}</div>
                  </td>
                  <td className="py-3 pr-4">
                    <div className="font-medium text-[#f5f1e8]">{o.restaurantName}</div>
                    <div className="text-[11px] text-[#8e8b82]">
                      {o.district} • {o.distanceKm} km
                    </div>
                  </td>
                  <td className="py-3 pr-4 font-mono-tech whitespace-nowrap">
                    <span className="text-[#8e8b82]">{o.targetTempC}°C</span> →{" "}
                    <span className="text-[#f5f1e8]">{o.observedTempC}°C</span>{" "}
                    <span className="text-[#22d3a6]">(pred {o.predictedArrivalTempC}°C)</span>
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
