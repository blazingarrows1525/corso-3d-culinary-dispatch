"use client";

import { useState } from "react";
import { PhotoLens } from "@/components/photo/PhotoLens";
import { useCityNow } from "@/components/city/useCityNow";
import { temperatureAfter, thermalCss } from "@/lib/thermal";

const DISH = "item-pizza-diavola";
const SERVE_C = 66.5;

/** The same pizza, half in a paper bag and half in our box, cooling in today's weather. */
export function BoxTest() {
  const [minutes, setMinutes] = useState(30);
  const now = useCityNow();
  const ambient = now?.tempC ?? 12;
  const bag = temperatureAfter(SERVE_C, ambient, minutes, false);
  const box = temperatureAfter(SERVE_C, ambient, minutes, true);

  return (
    <section className="wrap py-20 lg:py-32" aria-labelledby="box-title">
      <div className="mb-10 grid gap-6 lg:grid-cols-[1.3fr_1fr] lg:items-end">
        <h2 id="box-title" className="title-lg">
          One pizza, two ways to carry it
        </h2>
        <p className="lead">
          The left half rides in an ordinary paper bag. The right half rides in our insulated box. Drag the clock and
          watch the heat leave.
        </p>
      </div>

      <PhotoLens
        className="box-photo on-dark"
        photoUrl={`/food/${DISH}-960.webp`}
        photoUrlLarge={`/food/${DISH}-1400.webp`}
        mapUrl={`/food/${DISH}-map.webp`}
        label="Heat view of a pizza, bag against box"
        serveC={bag}
        serveBC={box}
        ambientC={ambient}
        thermalAll
        split={0.5}
        steam={0}
        light={0.4}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/food/${DISH}-960.webp`}
          srcSet={`/food/${DISH}-640.webp 640w, /food/${DISH}-960.webp 960w, /food/${DISH}-1400.webp 1400w`}
          sizes="92vw"
          alt="Diavola pizza seen from above"
          width={1400}
          height={1050}
          loading="lazy"
          decoding="async"
        />
      </PhotoLens>

      <div className="mt-6 grid grid-cols-2 gap-6">
        {[
          { name: "Paper bag", c: bag },
          { name: "Our box", c: box },
        ].map((x) => (
          <div key={x.name} className="border-t-8 pt-4" style={{ borderColor: thermalCss(x.c) }}>
            <p className="reading text-[clamp(2.75rem,8vw,7.5rem)]">{x.c.toFixed(0)}°</p>
            <p className="mt-2 text-lg text-ink-2">{x.name}</p>
          </div>
        ))}
      </div>

      <label className="mt-10 block">
        <span className="flex flex-wrap justify-between gap-2 text-lg">
          <span className="font-semibold tabular-nums">{minutes} minutes since the oven</span>
          <span className="text-ink-2">
            {now?.available ? `Riding through ${Math.round(ambient)} °C, New York right now` : `Riding through ${ambient} °C`}
          </span>
        </span>
        <input
          type="range"
          min={0}
          max={60}
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
          aria-valuetext={`${minutes} minutes. Paper bag ${bag.toFixed(0)} degrees, our box ${box.toFixed(0)} degrees.`}
          className="range mt-3 w-full"
        />
      </label>
      <p className="mt-3 max-w-[70ch] text-sm text-ink-2">
        Worked out with the cooling law our delivery predictions start from, not filmed with a camera.
      </p>
    </section>
  );
}
