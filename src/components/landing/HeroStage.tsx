"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";
import { PhotoLens } from "@/components/photo/PhotoLens";
import { useCityNow } from "@/components/city/useCityNow";
import { THERMAL_MAX_C, temperatureAfter } from "@/lib/thermal";

const NARROW = "(max-width: 1023px)";
const subscribe = (fn: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener("change", fn);
  return () => m.removeEventListener("change", fn);
};

/** The hero photograph and, on its edge, the scale that explains the colours in the lens. */
export function HeroStage({ dishName, serveC }: { dishName: string; serveC: number }) {
  const narrow = useSyncExternalStore(subscribe, () => window.matchMedia(NARROW).matches, () => false);
  const now = useCityNow();
  const mark = useRef<HTMLSpanElement>(null);
  const onReading = useCallback((t: number) => {
    const el = mark.current;
    if (!el) return;
    el.style.setProperty("--at", `${Math.min(100, Math.max(0, (t / THERMAL_MAX_C) * 100)).toFixed(2)}%`);
    el.classList.toggle("is-top", t > 66); // it would sit on the 75° label
    el.firstElementChild!.textContent = `${t.toFixed(1)}°`;
  }, []);

  return (
    <div className="hero-stage">
      <div className="hero-scale" aria-hidden="true">
        <span
          ref={mark}
          className={`hero-scale-mark ${serveC > 66 ? "is-top" : ""}`}
          style={{ ["--at" as string]: `${(serveC / THERMAL_MAX_C) * 100}%` }}
        >
          <span>{serveC.toFixed(1)}°</span>
        </span>
        <span className="hero-scale-max">75°</span>
        <span className="hero-scale-min">0°</span>
      </div>
      <PhotoLens
        className="hero-photo"
        photoUrl={narrow ? "/food/hero-tall-960.webp" : "/food/hero-wide-1200.webp"}
        photoUrlLarge={narrow ? undefined : "/food/hero-wide-2000.webp"}
        mapUrl={narrow ? "/food/hero-tall-map.webp" : "/food/hero-wide-map.webp"}
        label={`Heat view of ${dishName}`}
        serveC={serveC}
        ambientC={now?.tempC ?? 12}
        focal={narrow ? [0.5, 0.42] : [0.5, 0.4]}
        rest={narrow ? [0.6, 0.42] : [0.6, 0.4]}
        lensRadius={narrow ? 0.24 : 0.19}
        drift
        readout={false}
        onReading={onReading}
      >
        <picture>
          <source media={NARROW} srcSet="/food/hero-tall-640.webp 640w, /food/hero-tall-960.webp 960w" sizes="100vw" />
          <img
            src="/food/hero-wide-1200.webp"
            srcSet="/food/hero-wide-1200.webp 1200w, /food/hero-wide-2000.webp 2000w"
            sizes="75vw"
            alt="A black bowl of ramen with pork, spring onion and two halves of a soft egg"
            width={1200}
            height={800}
            fetchPriority="high"
            decoding="async"
          />
        </picture>
      </PhotoLens>
    </div>
  );
}

/** One sentence of live context: today's weather and what it does to this bowl. */
export function HeroNow({ serveC }: { serveC: number }) {
  const now = useCityNow();
  if (!now?.available) {
    return <p className="hero-now">Served at {serveC} °C. After 20 minutes in our box it has barely moved.</p>;
  }
  const after = temperatureAfter(serveC, now.tempC, 20, true);
  return (
    <p className="hero-now">
      It is {Math.round(now.tempC)} °C and {now.summary} in Manhattan right now. This bowl would still be at{" "}
      {Math.round(after)} °C after a 20 minute ride.
    </p>
  );
}
