import type { Metadata } from "next";
import Link from "next/link";
import { MlStressSimulator } from "@/components/ml/MlStressSimulator";
import { runMlInference } from "@/lib/ml/engine";
import { getMlGatesSnapshot } from "@/lib/ml/snapshot";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

function serverDecisionBadge(status: "PASS" | "WARN" | "BLOCK") {
  if (status === "PASS") return "border-[#22d3a6]/45 bg-[#22d3a6]/15 text-[#3be8bc]";
  if (status === "WARN") return "border-[#f5b942]/45 bg-[#f5b942]/15 text-[#fbbf24]";
  return "border-[#ef4444]/45 bg-[#ef4444]/15 text-[#f87171]";
}

export const metadata: Metadata = buildMetadata({
  title: "ML Quality Gates & Conformal Telemetry Observatory",
  description:
    "Live GroupKFold, 90% Split Conformalized Quantile Regression, monotonic HistGradientBoosting, Platt calibration, and kinematic IsolationForest dispatch gates.",
  path: "/ml-gates",
});

export default async function MlGatesPage() {
  const data = await getMlGatesSnapshot();
  const initialStress = runMlInference({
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
  });

  const passedCount = data.gates.filter((g) => g.passed).length;
  const cm = data.metrics.delay.confusionMatrix;
  const districtEntries = Object.entries(data.metrics.thermal.districtMaeC);
  const districtSpread =
    Math.max(...districtEntries.map(([, v]) => v)) -
    Math.min(...districtEntries.map(([, v]) => v));

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
      {/* Header Banner */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <p className="font-mono-tech text-[11px] uppercase tracking-widest text-[#3be8bc]">
            GroupKFold • Split CQR • Monotonic HistGB
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f1e8]">
            ML Quality Gates &amp; Conformal Telemetry Observatory
          </h1>
          <p className="text-sm text-[#c8c4b8] max-w-3xl">
            Newton Cooling Prior + monotonic <code>HistGradientBoostingRegressor</code> (90% Split CQR), GroupKFold Platt-calibrated <code>RandomForestClassifier</code>, and kinematic <code>IsolationForest</code>.
          </p>
        </div>

        <div className="shrink-0 rounded-xl border border-white/10 bg-[#0d1017] p-3.5 font-mono-tech text-xs space-y-1">
          <div className="text-[#3be8bc] font-semibold">
            {passedCount}/{data.gates.length} Gates Passed • 90% CQR: {data.metrics.thermal.conformalEmpiricalCoveragePct}% (±{data.metrics.thermal.conformalMeanWidthC}°C, {data.holdoutSamples} holdout)
          </div>
          <div className="text-[#c8c4b8] text-[11px]">
            {data.modelVersion} • SHA-256 {data.runtimeIntegrityOk ? "VERIFIED" : "TAMPERED"}: {data.artifactSha256.slice(0, 24)}…
          </div>
        </div>
      </section>

      {/* 7 Blocking ML Promotion Gates */}
      <section aria-labelledby="promotion-gates-heading" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="promotion-gates-heading" className="font-display text-xl font-semibold text-[#f5f1e8]">
            {data.gates.length} Statistical, Conformal &amp; Behavioral Gates
          </h2>
          <span className="font-mono-tech text-xs text-[#3be8bc]">STATUS: {data.promotionStatus}</span>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#10131b] divide-y divide-white/8">
          {data.gates.map((gate) => (
            <article
              key={gate.id}
              data-testid={`gate-${gate.id}`}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
            >
              <div className="min-w-0">
                <span className="font-mono-tech text-[11px] text-[#ff8652] mr-2">{gate.id}</span>
                <span className="font-display text-sm font-semibold text-[#f5f1e8]">{gate.name}</span>
              </div>
              <div className="font-mono-tech text-xs text-[#3be8bc] shrink-0">
                {gate.observed} • <strong className={gate.passed ? "text-[#3be8bc]" : "text-[#f87171]"}>{gate.passed ? "PASS" : "FAIL"}</strong>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Interactive Stress Simulator */}
      <MlStressSimulator initialStress={initialStress} />

      {/* Statistical & Conformal Visualizations Grid */}
      <section className="grid gap-5 lg:grid-cols-2">
        <article className="glass-panel rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
                Platt Sigmoid Calibration Reliability
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                ECE = {data.metrics.delay.ece} (&le; 0.05) • Brier = {data.metrics.delay.brierScore} • AUC {data.metrics.delay.holdoutRocAuc} vs Dummy {data.metrics.delay.dummyRocAuc}
              </p>
            </div>
          </div>

          <svg viewBox="0 0 360 205" className="w-full h-44 rounded-xl border border-white/10 bg-[#0b0d13]" role="img" aria-label="Platt Calibration Curve">
            <line x1={40} y1={180} x2={334} y2={20} stroke="rgba(255,255,255,0.28)" strokeDasharray="5 4" />
            <polyline
              fill="none"
              stroke="#22d3a6"
              strokeWidth="2.5"
              points={data.metrics.delay.calibrationCurve
                .map((b) => `${40 + b.confidence * 294},${180 - b.empiricalRate * 160}`)
                .join(" ")}
            />
            {data.metrics.delay.calibrationCurve.map((b) => (
              <circle
                key={b.binMid}
                cx={40 + b.confidence * 294}
                cy={180 - b.empiricalRate * 160}
                r={4.5}
                fill="#ff6b2c"
              />
            ))}
            <text x={187} y={198} textAnchor="middle" fill="#c8c4b8" fontSize="10">
              Predicted Late-SLA Probability (Out-of-Group Platt)
            </text>
          </svg>

          <p className="font-mono-tech text-xs text-[#c8c4b8]">
            Confusion: TN {cm[0]?.[0] ?? 0} • FP {cm[0]?.[1] ?? 0} • FN {cm[1]?.[0] ?? 0} • TP {cm[1]?.[1] ?? 0} • F1 {data.metrics.delay.f1Score} • IsoForest AUC {data.metrics.anomaly.rocAuc}
          </p>
        </article>

        <article className="glass-panel rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
                Residual Importance, PSI &amp; 90% CQR District Parity
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                MAE {data.metrics.thermal.holdoutMaeC}°C (-{data.metrics.thermal.rmseReductionVsPriorPct}% vs Newton Prior) • Spread {districtSpread.toFixed(4)}°C • R² {data.metrics.thermal.holdoutR2}
              </p>
            </div>
          </div>

          <div className="font-mono-tech text-xs text-[#f5f1e8] space-y-1">
            <div className="text-[#b7b3a8]">Top Permutation Signals:</div>
            <p className="text-[#c8c4b8]">
              {data.metrics.thermal.permutationImportance
                .slice(0, 4)
                .map((i) => `${i.feature}: ${i.importance.toFixed(4)}`)
                .join(" • ")}
            </p>
          </div>

          <div className="font-mono-tech text-xs text-[#3be8bc] space-y-1">
            <div className="text-[#b7b3a8]">District GroupKFold MAE (&le; 0.35°C spread):</div>
            <p>
              {districtEntries.map(([d, m]) => `${d} ${m.toFixed(3)}°C`).join(" • ")} • Hot/Cryo {data.metrics.thermal.hotMaeC}°/{data.metrics.thermal.coldMaeC}°C
            </p>
          </div>

          <div className="font-mono-tech text-xs text-[#c8c4b8] space-y-1">
            <div className="text-[#b7b3a8]">Max Feature PSI (&lt; 0.12):</div>
            <p>
              {Object.entries(data.metrics.psiFeatures)
                .sort(([, a], [, b]) => b - a)
                .slice(0, 4)
                .map(([feat, psi]) => `${feat}=${psi.toFixed(4)}`)
                .join(" • ")}
            </p>
          </div>
        </article>
      </section>

      {/* Live Scored Active Orders */}
      <section className="glass-panel rounded-2xl p-5 space-y-3 min-w-0">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
            Live Database Orders Scored by Runtime ML Gates
          </h2>
          <p className="text-xs text-[#c8c4b8]">
            Postgres telemetry scored on SSR by {data.modelVersion}
          </p>
        </div>

        <div className="divide-y divide-white/8 text-xs font-mono-tech">
          {data.liveOrderScores.slice(0, 3).map((o) => (
            <div key={o.orderId} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <Link href={`/orders/${o.orderId}`} prefetch={false} className="text-[#ff8652] hover:underline font-semibold mr-2">
                  {o.orderId}
                </Link>
                <span className="text-[#f5f1e8]">{o.restaurantName} ({o.district})</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[#3be8bc]">
                  Obs {o.observedTempC}°C ({o.predictedArrivalTempC}° [{o.conformalLowerTempC}°, {o.conformalUpperTempC}°]) • SLA {(o.delayRiskProbability * 100).toFixed(1)}%
                </span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${serverDecisionBadge(o.overallGateDecision)}`}>
                  {o.overallGateDecision}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
