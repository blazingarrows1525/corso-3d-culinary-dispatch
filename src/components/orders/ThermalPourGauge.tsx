"use client";

/**
 * Pour Scroll, applied to live data: the liquid level IS the order's
 * route progress (progress_pct) and the label IS the latest chamber reading.
 * Pure SVG/CSS so the tracker keeps its single WebGL context for the
 * evidence scene.
 */
export interface ThermalPourGaugeProps {
  progressPct: number;
  currentTempC: number;
  targetTempC: number;
  status: string;
  etaMinutes: number;
}

const WAVE_PATH =
  "M0 10 Q 25 2 50 10 T 100 10 T 150 10 T 200 10 V 40 H 0 Z";

export function ThermalPourGauge({
  progressPct,
  currentTempC,
  targetTempC,
  status,
  etaMinutes,
}: ThermalPourGaugeProps) {
  const pct = Math.min(100, Math.max(0, Math.round(progressPct)));
  const isCold = targetTempC < 20;
  const drift = Math.abs(currentTempC - targetTempC);
  const withinBand = drift <= 3;
  const deep = isCold ? "#0b3b52" : "#5a2a0c";
  const shallow = isCold ? "#38bdf8" : "#e08a3c";
  const delivered = status === "DELIVERED";
  const sealed = delivered || status === "ARRIVING";

  return (
    <section
      aria-label="Thermal vault"
      className="relative overflow-hidden rounded-2xl border border-line bg-paper-2 p-5"
      data-testid="thermal-pour-gauge"
      data-progress={pct}
    >
      <div className="flex flex-wrap items-center gap-5">
        <div
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={`Route ${pct}% complete, chamber ${currentTempC} degrees Celsius, target ${targetTempC}`}
          className="relative h-40 w-24 shrink-0"
        >
          {/* Glass vessel */}
          <div className="absolute inset-0 rounded-[18px] border border-line-strong bg-ink/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]" />
          <div
            className={`absolute -top-1.5 left-1/2 h-3 w-[104%] -translate-x-1/2 rounded-md transition-colors duration-500 ${
              sealed ? "bg-ok" : "bg-card"
            }`}
          />
          {/* Liquid */}
          <div className="absolute inset-[3px] overflow-hidden rounded-[15px]">
            <div
              className="absolute inset-x-0 bottom-0 transition-[height] duration-1000 ease-out"
              style={{
                height: `${Math.max(4, pct)}%`,
                background: `linear-gradient(180deg, ${shallow} 0%, ${deep} 100%)`,
              }}
            >
              <svg
                viewBox="0 0 200 40"
                preserveAspectRatio="none"
                className="pour-wave-slow absolute -top-[9px] left-0 h-3 w-[200%] opacity-60"
                aria-hidden="true"
              >
                <path d={WAVE_PATH} fill={shallow} />
              </svg>
              <svg
                viewBox="0 0 200 40"
                preserveAspectRatio="none"
                className="pour-wave absolute -top-[7px] left-0 h-3 w-[200%]"
                aria-hidden="true"
              >
                <path d={WAVE_PATH} fill={shallow} />
              </svg>
              <div className="absolute inset-x-0 top-0 h-px bg-ink/[0.04]" />
            </div>
          </div>
          <div className="absolute inset-y-3 left-2 w-1.5 rounded-full bg-ink/[0.04]" />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="font-mono-tech text-xs text-ink-3">
            Thermal Vault · live
          </div>
          <div className="flex items-baseline gap-3">
            <span className="font-mono-tech text-3xl font-bold text-ink">{pct}%</span>
            <span className="text-sm text-ink-2">
              {delivered ? "delivered" : `route complete · ${etaMinutes} min to go`}
            </span>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span
              className={`rounded-lg border px-2.5 py-1 font-mono-tech ${
                withinBand
                  ? "border-ok/40 text-ok"
                  : "border-warn/40 text-warn"
              }`}
            >
              {currentTempC}°C now · target {targetTempC}°C
            </span>
            <span className="rounded-lg border border-line px-2.5 py-1 font-mono-tech text-ink-2">
              {sealed ? "Seal engaged" : "Seal armed"}
            </span>
          </div>
          <p className="text-xs text-ink-2">
            The liquid level is this order&apos;s real route progress. The reading is the latest chamber
            telemetry, hash-chained into the evidence ledger.
          </p>
        </div>
      </div>
    </section>
  );
}
