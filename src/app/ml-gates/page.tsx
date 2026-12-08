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
    <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 space-y-6">
      {/* Header Banner */}
      <section className="glass-panel rounded-3xl p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="min-w-0 space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/10 px-3 py-1 font-mono-tech text-[11px] uppercase tracking-widest text-[#3be8bc]">
            <span>GroupKFold • Split CQR • Monotonic HistGB</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5f1e8]">
            ML Quality Gates &amp; Conformal Telemetry Observatory
          </h1>
          <p className="text-sm text-[#c8c4b8] max-w-3xl">
            Newton Cooling Prior + monotonic <code>HistGradientBoostingRegressor</code>{" "}
            with 90% Split CQR, GroupKFold Platt-calibrated{" "}
            <code>RandomForestClassifier</code>, and kinematic{" "}
            <code>IsolationForest</code>.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 shrink-0 min-w-0">
          <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3">
            <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#b7b3a8]">
              Promotion Gates
            </div>
            <div className="mt-1 flex items-center gap-2 font-display text-2xl font-semibold text-[#3be8bc]">
              <span>
                {passedCount}/{data.gates.length}
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0d1017] p-3">
            <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#b7b3a8]">
              90% CQR Coverage
            </div>
            <div className="mt-1 font-mono-tech text-lg font-semibold text-[#f5f1e8]">
              {data.metrics.thermal.conformalEmpiricalCoveragePct}%
            </div>
            <div className="text-[11px] text-[#b7b3a8]">
              ±{data.metrics.thermal.conformalMeanWidthC}°C • {data.holdoutSamples} holdout
            </div>
          </div>
          <div className="col-span-2 rounded-2xl border border-white/10 bg-[#0d1017] p-3 min-w-0">
            <div className="flex items-center justify-between gap-2 font-mono-tech text-[10px]">
              <span className="uppercase tracking-wider text-[#b7b3a8]">
                {data.modelVersion} • SHA-256
              </span>
              <span className="rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/12 px-2 py-0.5 text-[#3be8bc]">
                {data.runtimeIntegrityOk ? "VERIFIED" : "TAMPERED"}
              </span>
            </div>
            <div className="mt-1 font-mono-tech text-[11px] text-[#c8c4b8] truncate">
              {data.artifactSha256}
            </div>
          </div>
        </div>
      </section>

      {/* 7 Blocking ML Promotion Gates */}
      <section aria-labelledby="promotion-gates-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="promotion-gates-heading"
            className="font-display text-xl font-semibold text-[#f5f1e8]"
          >
            {data.gates.length} Statistical, Conformal &amp; Behavioral Gates
          </h2>
          <span className="font-mono-tech text-xs text-[#3be8bc]">
            STATUS: {data.promotionStatus}
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.gates.map((gate) => (
            <article
              key={gate.id}
              data-testid={`gate-${gate.id}`}
              className="glass-panel rounded-2xl p-4 min-w-0 border border-white/10 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                <span className="text-[#ff8652] break-all">{gate.id}</span>
                <span className={gate.passed ? "text-[#3be8bc] font-semibold" : "text-[#f87171] font-semibold"}>
                  {gate.passed ? "PASS" : "FAIL"}
                </span>
              </div>
              <h3 className="font-display text-base font-semibold text-[#f5f1e8]">{gate.name}</h3>
              <p className="font-mono-tech text-xs text-[#3be8bc] break-words">
                {gate.observed} <span className="text-[#b7b3a8]">({gate.threshold})</span>
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* Interactive Stress Simulator */}
      <MlStressSimulator initialStress={initialStress} />

      {/* Statistical & Conformal Visualizations Grid */}
      <section className="grid gap-5 lg:grid-cols-2">
        <article className="glass-panel rounded-3xl p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
                Platt Sigmoid Calibration Reliability
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                ECE = {data.metrics.delay.ece} (&le; 0.05) • Brier = {data.metrics.delay.brierScore}
              </p>
            </div>
            <span className="font-mono-tech text-xs text-[#3be8bc]">
              AUC {data.metrics.delay.holdoutRocAuc} vs Dummy {data.metrics.delay.dummyRocAuc}
            </span>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0b0d13] p-3">
            <svg viewBox="0 0 360 215" className="w-full h-48" role="img" aria-label="Platt Calibration Curve">
              {[0, 0.5, 1].map((t) => {
                const y = 185 - t * 160;
                return (
                  <g key={t}>
                    <line x1={42} y1={y} x2={334} y2={y} stroke="rgba(255,255,255,0.1)" />
                    <text x={34} y={y + 4} textAnchor="end" fill="#c8c4b8" fontSize="10" fontFamily="monospace">
                      {t.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              <line x1={42} y1={185} x2={334} y2={25} stroke="rgba(255,255,255,0.28)" strokeDasharray="5 4" />
              <polyline
                fill="none"
                stroke="#22d3a6"
                strokeWidth="2.5"
                points={data.metrics.delay.calibrationCurve
                  .map((b) => `${42 + b.confidence * 292},${185 - b.empiricalRate * 160}`)
                  .join(" ")}
              />
              {data.metrics.delay.calibrationCurve.map((b) => (
                <circle
                  key={b.binMid}
                  cx={42 + b.confidence * 292}
                  cy={185 - b.empiricalRate * 160}
                  r={Math.min(7, Math.max(3, Math.sqrt(b.count) * 0.45))}
                  fill="#ff6b2c"
                />
              ))}
              <text x={188} y={208} textAnchor="middle" fill="#c8c4b8" fontSize="10">
                Predicted Late-SLA Probability (Out-of-Group Platt)
              </text>
            </svg>
          </div>

          <div className="font-mono-tech text-xs text-[#c8c4b8] pt-1">
            Confusion: TN {cm[0]?.[0] ?? 0} • FP {cm[0]?.[1] ?? 0} • FN {cm[1]?.[0] ?? 0} • TP {cm[1]?.[1] ?? 0} • SLA F1 {data.metrics.delay.f1Score} • IsoForest AUC {data.metrics.anomaly.rocAuc}
          </div>
        </article>

        <article className="glass-panel rounded-3xl p-5 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
                Residual Importance, PSI &amp; 90% CQR District Parity
              </h3>
              <p className="text-xs text-[#c8c4b8]">
                Holdout MAE {data.metrics.thermal.holdoutMaeC}°C (-{data.metrics.thermal.rmseReductionVsPriorPct}% vs Newton Prior) • District spread {districtSpread.toFixed(4)}°C
              </p>
            </div>
            <span className="font-mono-tech text-xs text-[#3be8bc]">
              R² {data.metrics.thermal.holdoutR2}
            </span>
          </div>

          <div className="space-y-2">
            {data.metrics.thermal.permutationImportance.slice(0, 4).map((item) => (
              <div key={item.feature} className="space-y-1">
                <div className="flex justify-between font-mono-tech text-xs">
                  <span className="text-[#f5f1e8]">{item.feature}</span>
                  <span className="text-[#c8c4b8]">{item.importance.toFixed(4)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#ff6b2c] to-[#f5b942]"
                    style={{ width: `${Math.max(3, (item.importance / maxImportance) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 font-mono-tech text-xs">
            {districtEntries.map(([dist, mae]) => (
              <span key={dist} className="rounded-lg border border-white/10 bg-[#0d1017] px-2.5 py-1 text-[#f5f1e8]">
                {dist}: {mae.toFixed(3)}°C
              </span>
            ))}
            <span className="rounded-lg border border-[#ff6b2c]/30 bg-[#ff6b2c]/10 px-2.5 py-1 text-[#f5f1e8]">
              Hot/Cryo: {data.metrics.thermal.hotMaeC}° / {data.metrics.thermal.coldMaeC}°C
            </span>
          </div>

          <div className="font-mono-tech text-[11px] text-[#c8c4b8]">
            Max Feature PSI (&lt; 0.12):{" "}
            {Object.entries(data.metrics.psiFeatures)
              .sort(([, a], [, b]) => b - a)
              .slice(0, 4)
              .map(([feat, psi]) => `${feat}=${psi.toFixed(4)}`)
              .join(" • ")}
          </div>
        </article>
      </section>

      {/* Live Scored Active Orders */}
      <section className="glass-panel rounded-3xl p-5 space-y-3 min-w-0">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
            Live Database Orders Scored by Runtime ML Gates
          </h2>
          <p className="text-xs text-[#c8c4b8]">
            Real Postgres/SQLite telemetry scored on SSR by {data.modelVersion}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 font-mono-tech text-[11px] uppercase text-[#b7b3a8]">
                <th className="py-2.5 pr-4">Order</th>
                <th className="py-2.5 pr-4">Kitchen</th>
                <th className="py-2.5 pr-4">Obs vs 90% CQR</th>
                <th className="py-2.5 pr-4">SLA</th>
                <th className="py-2.5">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {data.liveOrderScores.slice(0, 3).map((o) => (
                <tr key={o.orderId}>
                  <td className="py-2.5 pr-4 font-mono-tech whitespace-nowrap">
                    <Link
                      href={`/orders/${o.orderId}`}
                      prefetch={false}
                      className="text-[#ff8652] hover:underline font-semibold"
                    >
                      {o.orderId}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-4 text-[#f5f1e8]">{o.restaurantName} ({o.district})</td>
                  <td className="py-2.5 pr-4 font-mono-tech whitespace-nowrap text-[#3be8bc]">
                    {o.observedTempC}°C ({o.predictedArrivalTempC}° [{o.conformalLowerTempC}°, {o.conformalUpperTempC}°])
                  </td>
                  <td className="py-2.5 pr-4 font-mono-tech text-[#f5f1e8]">
                    {(o.delayRiskProbability * 100).toFixed(1)}%
                  </td>
                  <td className="py-2.5">
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 font-mono-tech text-[10px] font-semibold ${serverDecisionBadge(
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
