/**
 * Shared, framework-free timeline for the "Kitchen to Doorstep" story.
 * Both the WebGL scene and the CSS fallback read from these keyframes so
 * the reduced-motion / no-WebGL experience stays visually in sync.
 */

export interface StoryAct {
  id: "golden" | "sunset" | "night" | "arrival";
  start: number;
  end: number;
  label: string;
}

export const STORY_ACTS: StoryAct[] = [
  { id: "golden", start: 0, end: 0.24, label: "Golden hour · Kitchen" },
  { id: "sunset", start: 0.24, end: 0.52, label: "Sunset · Dispatch" },
  { id: "night", start: 0.52, end: 0.82, label: "Night · In transit" },
  { id: "arrival", start: 0.82, end: 1, label: "Arrival · Proof" },
];

export function actIndexForProgress(p: number): number {
  for (let i = STORY_ACTS.length - 1; i >= 0; i -= 1) {
    if (p >= STORY_ACTS[i].start) return i;
  }
  return 0;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Piecewise-linear keyframe sampler with smoothstep easing between keys. */
export function sampleKeys(keys: Array<[number, number]>, p: number): number {
  if (p <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    const [p1, v1] = keys[i];
    const [p0, v0] = keys[i - 1];
    if (p <= p1) {
      const t = smoothstep(p0, p1, p);
      return v0 + (v1 - v0) * t;
    }
  }
  return keys[keys.length - 1][1];
}

/** Sun elevation in degrees: 4.5° golden hour → 0.6° sunset → −6° civil night. */
export const SUN_ELEVATION_KEYS: Array<[number, number]> = [
  [0, 4.5],
  [0.24, 3],
  [0.5, 0.6],
  [0.7, -6],
  [1, -7],
];

export const SUN_AZIMUTH_KEYS: Array<[number, number]> = [
  [0, 205],
  [1, 245],
];

export const TURBIDITY_KEYS: Array<[number, number]> = [
  [0, 10],
  [0.45, 8],
  [0.75, 2],
  [1, 2],
];

export const RAYLEIGH_KEYS: Array<[number, number]> = [
  [0, 3],
  [0.45, 3.4],
  [0.75, 0.6],
  [1, 0.6],
];

/** 0 = full day, 1 = full night. Drives windows, stars, scrims, liquid glow. */
export const NIGHT_KEYS: Array<[number, number]> = [
  [0, 0],
  [0.3, 0.08],
  [0.55, 0.55],
  [0.7, 1],
  [1, 1],
];

/** Thermal Vault fill level (0..1): empty at the pass, full in transit. */
export const FILL_KEYS: Array<[number, number]> = [
  [0, 0.18],
  [0.22, 0.22],
  [0.6, 0.94],
  [1, 0.94],
];

/** CSS fallback sky stops (top, horizon) per act, kept in step with Sky.js. */
export const FALLBACK_SKY: Array<{ top: string; horizon: string }> = [
  { top: "#3b5b8c", horizon: "#f4b56a" },
  { top: "#2a2350", horizon: "#ff7a3d" },
  { top: "#070b1d", horizon: "#1b2346" },
  { top: "#05070f", horizon: "#111a33" },
];
