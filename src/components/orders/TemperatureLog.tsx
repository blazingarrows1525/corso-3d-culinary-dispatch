"use client";

import { thermalCss } from "@/lib/thermal";
import type { OrderTelemetryPoint } from "@/lib/types";

const W = 1000;
const H = 260;

/** Every reading the box has sent, drawn in its own temperature colour. Drag to replay the trip. */
export function TemperatureLog({
  points,
  targetC,
  index,
  onIndex,
}: {
  points: OrderTelemetryPoint[];
  targetC: number;
  index: number | null;
  onIndex: (i: number | null) => void;
}) {
  if (points.length === 0) return <p className="text-ink-2">No readings yet. The first one arrives when the kitchen starts.</p>;
  const temps = points.map((p) => p.tempC);
  const lo = Math.floor(Math.min(...temps, targetC) - 2);
  const hi = Math.ceil(Math.max(...temps, targetC) + 2);
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (c: number) => H - ((c - lo) / (hi - lo)) * H;
  const at = index ?? points.length - 1;
  const p = points[at];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <p className="tabular-nums" aria-live="polite">
          <strong className="text-2xl font-bold tracking-tight">{p.tempC.toFixed(1)} °C</strong>
          <span className="ml-3 text-ink-2">
            {p.speedKmh.toFixed(0)} km/h, tilted {p.tiltDeg.toFixed(1)}°
          </span>
        </p>
        {points.length < 2 ? null : index !== null ? (
          <button type="button" onClick={() => onIndex(null)} className="link min-h-11 cursor-pointer font-semibold">
            Back to live
          </button>
        ) : (
          <span className="text-ink-2">Latest reading</span>
        )}
      </div>
      {points.length < 2 ? (
        <p className="text-ink-2">One reading so far. A line grows here as your order moves.</p>
      ) : (
        <>
          <div className="grid grid-cols-[2.75rem_1fr] gap-x-2">
            <div className="flex flex-col justify-between text-sm tabular-nums text-ink-2" aria-hidden="true">
              <span>{hi}°</span>
              <span>{lo}°</span>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-44 w-full overflow-visible" role="img" aria-label={`Temperature from ${temps[0].toFixed(1)} to ${temps[temps.length - 1].toFixed(1)} degrees, served at ${targetC}`}>
              <line x1="0" x2={W} y1={y(targetC)} y2={y(targetC)} stroke="var(--ink-3)" strokeDasharray="2 6" vectorEffect="non-scaling-stroke" />
              {points.slice(1).map((q, i) => (
                <line key={q.id ?? i} x1={x(i)} y1={y(points[i].tempC)} x2={x(i + 1)} y2={y(q.tempC)} stroke={thermalCss((q.tempC + points[i].tempC) / 2)} strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              ))}
              <line x1={x(at)} x2={x(at)} y1="0" y2={H} stroke="var(--ink)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </svg>
            <span />
            <input
              type="range"
              data-testid="telemetry-scrubber"
              min={0}
              max={points.length - 1}
              value={at}
              onChange={(e) => onIndex(Number(e.target.value))}
              aria-label="Replay the trip"
              aria-valuetext={`Reading ${at + 1} of ${points.length}, ${p.tempC.toFixed(1)} degrees`}
              className="range w-full"
            />
          </div>
          <p className="mt-1 text-sm text-ink-2">The dotted line is the serving temperature, {targetC} °C.</p>
        </>
      )}
    </div>
  );
}

