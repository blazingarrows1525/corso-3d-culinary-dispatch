/**
 * One temperature scale for the whole site: the photo lens, the map route, chips and charts all
 * read the same colours for the same degrees. 0 °C is deep violet, 75 °C is near white.
 */
export const THERMAL_MIN_C = 0;
export const THERMAL_MAX_C = 75;

// "Iron bow" ramp used by handheld thermal cameras, sampled at even steps.
export const THERMAL_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [8, 6, 40],
  [45, 12, 112],
  [104, 16, 142],
  [160, 26, 126],
  [206, 52, 78],
  [236, 98, 34],
  [250, 152, 18],
  [254, 208, 60],
  [255, 250, 222],
];

export function thermalRgb(tempC: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, (tempC - THERMAL_MIN_C) / (THERMAL_MAX_C - THERMAL_MIN_C)));
  const x = t * (THERMAL_STOPS.length - 1);
  const i = Math.min(THERMAL_STOPS.length - 2, Math.floor(x));
  const f = x - i;
  const a = THERMAL_STOPS[i];
  const b = THERMAL_STOPS[i + 1];
  return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * f)) as [number, number, number];
}

export function thermalCss(tempC: number): string {
  return `rgb(${thermalRgb(tempC).join(" ")})`;
}

export const THERMAL_GRADIENT_CSS = `linear-gradient(90deg, ${THERMAL_STOPS.map(
  (c) => `rgb(${c.join(" ")})`
).join(", ")})`;

/**
 * Newton cooling with the same constants as the physics prior in the ML engine
 * (`newtonPriorDriftC`): insulated box 0.135 /h, ordinary bag 0.345 /h, both x1.45.
 */
export function temperatureAfter(
  startC: number,
  ambientC: number,
  minutes: number,
  insulated: boolean
): number {
  const k = (insulated ? 0.135 : 0.345) * 1.45;
  return ambientC + (startC - ambientC) * Math.exp((-k * minutes) / 60);
}
