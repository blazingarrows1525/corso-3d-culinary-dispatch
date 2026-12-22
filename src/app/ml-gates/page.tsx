import type { Metadata } from "next";
import Link from "next/link";
import { RideForecast } from "@/components/ml/RideForecast";
import { Temp } from "@/components/marketplace/DishCard";
import { runMlInference } from "@/lib/ml/engine";
import { FIRST_RIDE } from "@/lib/ml/example-ride";
import { getMlGatesSnapshot } from "@/lib/ml/snapshot";
import { STATUS_LABEL } from "@/lib/order-status";
import { buildMetadata } from "@/lib/seo";
import type { OrderStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildMetadata({
  title: "Predictions",
  description:
    "How CORSO predicts when your food arrives and how hot it will be: ride times learned from real deliveries, tested on rides the model had never seen.",
  path: "/ml-gates",
});

const n = (v: number) => v.toLocaleString("en-US");

function ErrorBars({ title, rides, rows }: { title: string; rides: number; rows: Array<[string, number]> }) {
  const max = Math.max(...rows.map(([, v]) => v));
  return (
    <figure>
      <figcaption className="mb-4 text-ink-2">
        <strong className="text-ink">{title}</strong>, {n(rides)} rides
      </figcaption>
      <table className="w-full">
        <caption className="sr-only">Average error in minutes</caption>
        <tbody>
          {rows.map(([name, v], i) => (
            <tr key={name}>
              <th scope="row" className={`w-[42%] py-1.5 pr-4 text-left ${i === 0 ? "font-bold" : "font-normal text-ink-2"}`}>
                {name}
              </th>
              <td className="py-1.5">
                <span className="flex items-center gap-2.5">
                  <span className={`block h-5 rounded-r ${i === 0 ? "bg-ink" : "bg-ink/25"}`} style={{ width: `${(v / max) * 74}%` }} aria-hidden="true" />
                  <span className={`tabular-nums ${i === 0 ? "font-bold" : "text-ink-2"}`}>{v.toFixed(1)}</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Said against happened. On the line means the odds can be taken at face value. */
function OddsChart({ curve }: { curve: Array<{ predicted: number; actual: number; rides: number }> }) {
  const top = 0.6;
  const x = (v: number) => 44 + (v / top) * 300;
  const y = (v: number) => 300 - (v / top) * 280;
  return (
    <svg viewBox="0 0 360 340" className="w-full max-w-md" role="img" aria-label="Predicted against actual share of late rides, in ten equal groups. Every group sits close to the line.">
      {[0, 0.2, 0.4, 0.6].map((v) => (
        <g key={v} className="fill-ink-2 text-[13px] tabular-nums">
          <line x1={44} x2={344} y1={y(v)} y2={y(v)} className="stroke-ink/10" />
          <text x={36} y={y(v) + 4} textAnchor="end">
            {v * 100}%
          </text>
          <text x={x(v)} y={320} textAnchor="middle">
            {v * 100}%
          </text>
        </g>
      ))}
      <line x1={x(0)} y1={y(0)} x2={x(top)} y2={y(top)} className="stroke-ink-3" strokeDasharray="3 5" />
      {curve.map((c) => (
        <circle key={c.predicted} cx={x(c.predicted)} cy={y(c.actual)} r={6} className="fill-ink stroke-paper" strokeWidth={2}>
          <title>{`Said ${(c.predicted * 100).toFixed(1)}%, happened ${(c.actual * 100).toFixed(1)}%, ${n(c.rides)} rides`}</title>
        </circle>
      ))}
    </svg>
  );
}

export default async function PredictionsPage() {
  const data = await getMlGatesSnapshot();
  const { laterDays, newAreas } = data.ride;
  const bars = (r: typeof laterDays): Array<[string, number]> => [
    ["Our model", r.maeMinutes],
    ["Minutes per kilometre", r.baselineMaeMinutes.straightLine],
    ["Always the average", r.baselineMaeMinutes.alwaysTheMedian],
    ["Distance \u00f7 riding speed", r.baselineMaeMinutes.oldFormula],
  ];

  return (
    <div className="wrap space-y-24 pb-28 pt-10 lg:space-y-32 lg:pt-16">
      <header className="space-y-6">
        <h1 className="title-xl">Predictions</h1>
        <p className="lead max-w-[58ch]">
          When will it arrive, and will it still be hot? We learned ride times from {n(data.counts.train)} real food
          deliveries, then tested on {n(laterDays.rides + newAreas.rides)} rides the model had never seen.
        </p>
      </header>

      <RideForecast initial={runMlInference(FIRST_RIDE)} />

      <section aria-labelledby="error-title" className="space-y-10">
        <div className="space-y-4">
          <h2 id="error-title" className="title-lg max-w-[20ch]">
            {laterDays.maeMinutes.toFixed(1)} minutes off, on average
          </h2>
          <p className="lead max-w-[58ch]">
            That is on rides from later days. In four areas it had never been shown at all, {newAreas.maeMinutes.toFixed(1)}. Dividing the
            distance by the speed of a bicycle, as we used to, misses by {laterDays.baselineMaeMinutes.oldFormula.toFixed(0)}.
          </p>
        </div>
        <div className="grid gap-12 lg:grid-cols-2 lg:gap-20">
          <ErrorBars title="Later days" rides={laterDays.rides} rows={bars(laterDays)} />
          <ErrorBars title="New areas" rides={newAreas.rides} rows={bars(newAreas)} />
        </div>
        <p className="text-sm text-ink-2">Average error in minutes. Shorter is better.</p>
      </section>

      <section aria-labelledby="odds-title" className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-20">
        <div className="space-y-4">
          <h2 id="odds-title" className="title-lg max-w-[16ch]">
            When it says one in five, it means it
          </h2>
          <p className="lead">
            We sorted {n(laterDays.rides)} rides by how likely the model thought they were to run late, and compared each
            tenth with what happened. A dot on the line is a promise kept.
          </p>
          <details className="max-w-md">
            <summary className="link min-h-11 cursor-pointer font-semibold">The same as a table</summary>
            <table className="mt-3 w-full tabular-nums">
              <thead>
                <tr className="border-b border-line text-left">
                  <th className="py-2 font-semibold">Said late</th>
                  <th className="py-2 font-semibold">Were late</th>
                  <th className="py-2 text-right font-semibold">Rides</th>
                </tr>
              </thead>
              <tbody>
                {laterDays.calibrationCurve.map((c) => (
                  <tr key={c.predicted} className="border-b border-line">
                    <td className="py-1.5">{(c.predicted * 100).toFixed(1)}%</td>
                    <td className="py-1.5">{(c.actual * 100).toFixed(1)}%</td>
                    <td className="py-1.5 text-right">{n(c.rides)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
        <figure>
          <figcaption className="mb-3 text-sm text-ink-2">Share of rides that ran late. Up: what happened. Across: what we said.</figcaption>
          <OddsChart curve={laterDays.calibrationCurve} />
        </figure>
      </section>

      <section aria-labelledby="checks-title" className="space-y-6">
        <h2 id="checks-title" className="title-lg max-w-[22ch]">
          {data.gates.length} checks before a model goes live
        </h2>
        <p className="lead max-w-[58ch]">Fail one, and the old model stays.</p>
        <ul className="border-t border-line">
          {data.gates.map((g) => (
            <li key={g.id} data-testid={`gate-${g.id}`} className="grid gap-x-8 gap-y-1 border-b border-line py-4 lg:grid-cols-[1.1fr_1.2fr_1fr_auto]">
              <strong>{g.name}</strong>
              <span className="text-ink-2">{g.threshold}</span>
              <span className="tabular-nums">{g.observed}</span>
              <span className={`font-semibold ${g.passed ? "text-ok" : "text-bad"}`}>{g.passed ? "Passed" : "Failed"}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="sample-title" className="space-y-6">
        <h2 id="sample-title" className="title-lg">
          On our sample orders
        </h2>
        <ul className="border-t border-line">
          {data.liveOrderScores.map((o) => (
            <li key={o.orderId} className="grid gap-x-8 gap-y-2 border-b border-line py-4 lg:grid-cols-[1.4fr_1fr_1fr_auto] lg:items-center">
              <span>
                <strong>{o.restaurantName}</strong>
                <span className="block text-sm text-ink-2">
                  {STATUS_LABEL[o.status as OrderStatus]}, {o.distanceKm.toFixed(1)} km
                </span>
              </span>
              <span className="tabular-nums">
                {Math.round(o.rideMinutes.low)} to {Math.round(o.rideMinutes.high)} min ride
              </span>
              <span className="flex items-center gap-2">
                <Temp c={Math.round(o.predictedArrivalTempC)} /> at the door
              </span>
              <Link href={`/orders/${o.orderId}`} prefetch={false} className="link font-semibold">
                Open the order
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="real-title" className="grid gap-10 border-t border-line pt-12 lg:grid-cols-[1fr_1.6fr] lg:gap-20">
        <h2 id="real-title" className="title-lg">
          What is real here
        </h2>
        <dl className="space-y-6">
          {[
            [
              "Ride times and lateness: real",
              `${n(data.counts.orders)} orders by ${n(data.counts.riders)} riders over eight days in one Chinese city, published by Meituan. Riders in New York will differ, so treat the numbers as a well-tested starting point.`,
            ],
            [
              "Temperature: a cooling law",
              "Food loses heat in proportion to the gap with the air around it. Our rate for a bag sits between two published measurements, soup in a tub and chicken in a delivery bag. The box is assumed to be two and a half times better.",
            ],
            [
              "Rough handling: simulated",
              `Nobody publishes recordings of dropped dinners, so this detector learned from invented sensor readings. It catches ${data.custody.caughtPct.toFixed(1)}% of invented accidents, which says little about real ones.`,
            ],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="font-semibold">{k}</dt>
              <dd className="mt-1 max-w-[62ch] text-ink-2">{v}</dd>
            </div>
          ))}
          <p className="text-sm text-ink-2">
            {data.acknowledgement} {data.licence}{" "}
            <Link href="/credits" className="link">
              All sources
            </Link>
          </p>
        </dl>
      </section>
    </div>
  );
}
