"use client";

import { useEffect, useState } from "react";
import type { CityNow } from "@/lib/city/weather";

let cached: Promise<CityNow> | null = null;

/** Live Manhattan weather, fetched once per page view and shared by every component. */
export function useCityNow(): CityNow | null {
  const [now, setNow] = useState<CityNow | null>(null);
  useEffect(() => {
    let on = true;
    cached ??= fetch("/api/city-now").then((r) => {
      if (!r.ok) throw new Error("weather unavailable");
      return r.json() as Promise<CityNow>;
    });
    cached.then(
      (v) => on && setNow(v),
      () => {
        cached = null;
      }
    );
    return () => {
      on = false;
    };
  }, []);
  return now;
}
