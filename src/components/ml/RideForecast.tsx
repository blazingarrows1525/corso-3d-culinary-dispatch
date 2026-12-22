"use client";

import { useEffect, useState } from "react";
import { PhotoLens } from "@/components/photo/PhotoLens";
import type { GateStatus, MlInferenceResult } from "@/lib/ml/engine";
import { FIRST_RIDE, type Ride } from "@/lib/ml/example-ride";
import { dishPhoto } from "@/lib/photos";
import { thermalCss } from "@/lib/thermal";

const EXAMPLES: Array<{ name: string; ride: Partial<Ride> }> = [
  { name: "Round the corner", ride: { distanceKm: 0.6 } },
  { name: "Across town, freezing, in a bag", ride: { distanceKm: 5.5, ambientTempC: -6, thermalVaultUpgrade: false, promisedMin: 40 } },
  { name: "Friday rush, four orders", ride: { distanceKm: 2.6, carried: 4, hourOfDay: 18 } },
  { name: "Knocked over on the way", ride: { maxTiltDeg: 18.5, gForcePeak: 2.85 } },
  { name: "Somewhere we don\u2019t go", ride: { district: "Bronx" } },
];

const VERDICT: Record<GateStatus, { word: string; tone: string }> = {
  PASS: { word: "Fine", tone: "text-ok" },
  WARN: { word: "Watch it", tone: "text-warn" },
  BLOCK: { word: "Stop", tone: "text-bad" },
};
const SCALE_MIN = 90;
const RAMEN = dishPhoto("item-ramen-black");
const pct = (minutes: number) => `${Math.min(100, (minutes / SCALE_MIN) * 100)}%`;

function Slider({
  label,
  value,
  shown,
  onChange,
  ...range
}: {
  label: string;
  value: number;
  shown: string;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <label className="block">
      <span className="flex justify-between font-semibold">
        <span>{label}</span>
        <span className="tabular-nums">{shown}</span>
      </span>
      <input type="range" className="range w-full" value={value} aria-valuetext={shown} onChange={(e) => onChange(Number(e.target.value))} {...range} />
    </label>
  );
}

/** Change the ride and watch the soup, the clock and the odds change with it. */
export function RideForecast({ initial }: { initial: MlInferenceResult }) {
  const [ride, setRide] = useState<Ride>(FIRST_RIDE);
  const [answer, setAnswer] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (ride === FIRST_RIDE) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/ml/gates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(ride),
          signal: abort.signal,
        });
        const json = await res.json();
        if (res.ok) setAnswer(json.inference);
        setProblem(res.ok ? null : json.error);
      } catch {
        if (!abort.signal.aborted) setProblem("The prediction did not arrive. Check your connection.");
      }
    }, 140);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [ride]);

  const set = (patch: Partial<Ride>) => setRide((r) => ({ ...r, ...patch }));
  const { rideMinutes: m } = answer;
  const late = Math.round(answer.delayRiskProbability * 100);
  const wait = ride.prepWaitMin;

  return (
    <section aria-labelledby="try-title" className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <h2 id="try-title" className="title-lg">
          Try a ride
        </h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Examples">
          {EXAMPLES.map((e) => (
            <button key={e.name} type="button" onClick={() => setRide({ ...FIRST_RIDE, ...e.ride })} className="btn btn-line min-h-11">
              {e.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:gap-14">
        <div className="on-dark relative min-h-[420px] overflow-hidden rounded-2xl bg-night text-white lg:min-h-[620px]">
          <PhotoLens
            className="absolute inset-0"
            photoUrl={RAMEN.src}
            photoUrlLarge={RAMEN.large}
            mapUrl={RAMEN.map}
            label="Heat view of a bowl of ramen at the predicted temperature"
            serveC={answer.predictedArrivalTempC}
            ambientC={ride.ambientTempC}
            thermalAll
            steam={answer.predictedArrivalTempC > 50 ? 0.5 : 0}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={RAMEN.src} srcSet={RAMEN.srcSet} sizes="(min-width: 1024px) 55vw, 92vw" alt="A bowl of black garlic ramen" width={1400} height={1050} className="h-full w-full object-cover" />
          </PhotoLens>
          <div className="tracker-hud" style={{ left: "1.5rem", top: "1.5rem" }} aria-live="polite">
            <span className="journey-swatch" style={{ background: thermalCss(answer.predictedArrivalTempC) }} aria-hidden="true" />
            <div>
              <p className="reading journey-temp">{answer.predictedArrivalTempC.toFixed(0)}°</p>
              <p className="mt-2 font-semibold tabular-nums">
                at the door. Nine times in ten, {answer.conformalLowerTempC.toFixed(0)} to {answer.conformalUpperTempC.toFixed(0)} °C
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <Slider label="Distance, as the crow flies" value={ride.distanceKm} shown={`${ride.distanceKm.toFixed(1)} km`} min={0.2} max={9} step={0.1} onChange={(distanceKm) => set({ distanceKm })} />
          <Slider label="Outside" value={ride.ambientTempC} shown={`${ride.ambientTempC} °C`} min={-15} max={38} onChange={(ambientTempC) => set({ ambientTempC })} />
          <Slider label="Time of day" value={ride.hourOfDay} shown={`${String(ride.hourOfDay).padStart(2, "0")}:00`} min={0} max={23} onChange={(hourOfDay) => set({ hourOfDay })} />
          <Slider label="Orders in the bag" value={ride.carried} shown={String(ride.carried)} min={1} max={6} onChange={(carried) => set({ carried })} />
          <Slider label="Promised within" value={ride.promisedMin} shown={`${ride.promisedMin} min`} min={20} max={60} step={5} onChange={(promisedMin) => set({ promisedMin })} />
          <div className="grid grid-cols-2 gap-2 pt-1" role="group" aria-label="Carried in">
            {[true, false].map((box) => (
              <button
                key={String(box)}
                type="button"
                aria-pressed={ride.thermalVaultUpgrade === box}
                onClick={() => set({ thermalVaultUpgrade: box })}
                className="min-h-12 cursor-pointer rounded-lg border border-line-strong px-4 font-semibold hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
              >
                {box ? "Insulated box" : "Standard bag"}
              </button>
            ))}
          </div>

          <figure className="border-t border-line pt-5">
            <figcaption className="mb-9 font-semibold">
              Minutes from ordering: {Math.round(wait + m.low)} to {Math.round(wait + m.high)}
            </figcaption>
            <div className="relative h-4 rounded-sm bg-ink/10" aria-hidden="true">
              <span className="absolute inset-y-0 left-0 rounded-l-sm bg-ink-3/50" style={{ width: pct(wait) }} />
              <span className="absolute inset-y-0 rounded-sm bg-ink transition-[left,width] duration-300" style={{ left: pct(wait + m.low), width: `calc(${pct(wait + m.high)} - ${pct(wait + m.low)})` }} />
              <span className="absolute -inset-y-1 w-1 rounded-sm bg-card ring-2 ring-ink transition-[left] duration-300" style={{ left: pct(wait + m.mid) }} />
              <span className="absolute -top-7 bottom-0 border-l-2 border-dashed border-bad transition-[left] duration-300" style={{ left: pct(ride.promisedMin) }}>
                <span className="absolute -top-0.5 left-1.5 whitespace-nowrap text-sm font-semibold text-bad">Promised</span>
              </span>
            </div>
            <p className="mt-2 flex justify-between text-sm tabular-nums text-ink-2" aria-hidden="true">
              <span>Waiting at the kitchen, then riding</span>
              <span>{SCALE_MIN} min</span>
            </p>
          </figure>

          <figure className="grid grid-cols-[auto_1fr] items-center gap-5 border-t border-line pt-5">
            <div className="grid grid-cols-10 gap-[3px]" role="img" aria-label={`${late} of 100 dots are filled`}>
              {Array.from({ length: 100 }, (_, i) => (
                <span key={i} className={`h-2.5 w-2.5 rounded-full transition-colors duration-300 ${i < late ? "bg-bad" : "bg-ink/15"}`} />
              ))}
            </div>
            <figcaption aria-live="polite">
              <strong className="reading block text-4xl">{late} in 100</strong>
              <span className="mt-2 block text-ink-2">rides like this one would break the promise.</span>
            </figcaption>
          </figure>
        </div>
      </div>

      {problem && (
        <p role="alert" className="rounded-lg bg-bad/10 px-4 py-3 text-bad">
          {problem}
        </p>
      )}
      <ul className="grid border-t border-line sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-8" data-testid="runtime-checks" data-decision={answer.overallGateDecision}>
        {answer.runtimeGates.map((g) => (
          <li key={g.id} className="border-b border-line py-4">
            <p className="flex justify-between gap-3 font-semibold">
              <span>{g.name}</span>
              <span className={VERDICT[g.status].tone}>{VERDICT[g.status].word}</span>
            </p>
            <p className="mt-1 text-ink-2">{g.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
