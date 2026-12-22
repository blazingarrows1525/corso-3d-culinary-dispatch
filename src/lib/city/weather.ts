import { getCachedSsr } from "@/lib/ssr-cache";

export interface CityNow {
  available: boolean;
  tempC: number;
  feelsC: number;
  windKmh: number;
  windDeg: number;
  cloudPct: number;
  rainMm: number;
  snowCm: number;
  summary: string;
}

/** Used when the feed is unreachable, and flagged as such so the UI never calls it live. */
export const CITY_FALLBACK: CityNow = {
  available: false,
  tempC: 12,
  feelsC: 11,
  windKmh: 12,
  windDeg: 270,
  cloudPct: 30,
  rainMm: 0,
  snowCm: 0,
  summary: "mild",
};

function describe(code: number): string {
  if (code === 0) return "clear";
  if (code <= 2) return "partly cloudy";
  if (code === 3) return "overcast";
  if (code <= 48) return "foggy";
  if (code <= 57) return "drizzling";
  if (code <= 67) return "raining";
  if (code <= 77) return "snowing";
  if (code <= 82) return "showery";
  if (code <= 86) return "snow showers";
  return "stormy";
}

const FEED =
  "https://api.open-meteo.com/v1/forecast?latitude=40.735&longitude=-73.9965&current=temperature_2m,apparent_temperature,rain,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m";

/** Current Manhattan weather from Open-Meteo (CC BY 4.0), cached for ten minutes. */
export async function getCityNow(): Promise<CityNow> {
  try {
    return await getCachedSsr("city-now:v1", 600_000, async () => {
      const res = await fetch(FEED, { signal: AbortSignal.timeout(2500), cache: "no-store" });
      if (!res.ok) throw new Error(`weather feed ${res.status}`);
      const c = ((await res.json()) as { current?: Record<string, unknown> }).current ?? {};
      const num = (k: string) => {
        const v = Number(c[k]);
        if (!Number.isFinite(v)) throw new Error(`weather feed missing ${k}`);
        return v;
      };
      return {
        available: true,
        tempC: num("temperature_2m"),
        feelsC: num("apparent_temperature"),
        windKmh: num("wind_speed_10m"),
        windDeg: num("wind_direction_10m"),
        cloudPct: num("cloud_cover"),
        rainMm: num("rain"),
        snowCm: num("snowfall"),
        summary: describe(num("weather_code")),
      };
    });
  } catch {
    return CITY_FALLBACK;
  }
}
