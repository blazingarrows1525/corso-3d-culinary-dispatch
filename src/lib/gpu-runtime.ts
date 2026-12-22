/**
 * Renderer-agnostic GPU plumbing shared by the raw WebGL2 photo lens and the three.js scenes.
 * Nothing in here may import three.js: the photo lens ships without it.
 */

// ---------------------------------------------------------------------------
// Context slots: at most two live GPU contexts, oldest evicted first
// ---------------------------------------------------------------------------

const MAX_LIVE_CONTEXTS = 2;

interface ContextSlot {
  id: string;
  evict: () => void;
}

let slots: ContextSlot[] = [];

export function acquireWebGLSlot(id: string, evict: () => void): () => void {
  slots = slots.filter((s) => s.id !== id);
  while (slots.length >= MAX_LIVE_CONTEXTS) {
    const oldest = slots.shift();
    try {
      oldest?.evict();
    } catch {
      // An evicted scene failing to clean up must not block the next one.
    }
  }
  const slot = { id, evict };
  slots.push(slot);
  return () => {
    slots = slots.filter((s) => s !== slot);
  };
}

// ---------------------------------------------------------------------------
// Viewport & document visibility (0 frames offscreen or in a hidden tab)
// ---------------------------------------------------------------------------

export function createViewportPauseController(
  container: HTMLElement,
  onActiveChange: (isActive: boolean) => void
): { isActive: () => boolean; dispose: () => void } {
  let intersecting = true;
  let visible = !document.hidden;
  let lastNotified = intersecting && visible;

  const evaluate = () => {
    const next = intersecting && visible;
    if (next !== lastNotified) {
      lastNotified = next;
      onActiveChange(next);
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      intersecting = entry.isIntersecting;
      evaluate();
    },
    { threshold: 0.01 }
  );
  observer.observe(container);

  const handleVisibility = () => {
    visible = !document.hidden;
    evaluate();
  };
  document.addEventListener("visibilitychange", handleVisibility);

  return {
    isActive: () => intersecting && visible,
    dispose: () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", handleVisibility);
    },
  };
}

// ---------------------------------------------------------------------------
// Quality: detected tier, user override, adaptive resolution
// ---------------------------------------------------------------------------

export type GpuTier = "none" | "low" | "high" | "ultra";
export type QualityPreference = "auto" | "ultra" | "low" | "off";

const QUALITY_KEY = "corso_graphics_v1";
export const QUALITY_EVENT = "corso:graphics-quality";

export function getQualityPreference(): QualityPreference {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    return v === "ultra" || v === "low" || v === "off" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function setQualityPreference(value: QualityPreference): void {
  try {
    localStorage.setItem(QUALITY_KEY, value);
  } catch {
    // Private mode: the choice still applies to this page view through the event.
  }
  detected = null;
  window.dispatchEvent(new CustomEvent(QUALITY_EVENT, { detail: value }));
}

let detected: GpuTier | null = null;

/** Probes the GPU once. Software rasterisers report "none": photos then stay photos. */
export function getGpuTier(): GpuTier {
  const pref = getQualityPreference();
  if (pref === "off") return "none";
  if (detected) return detected;
  let tier: GpuTier = "none";
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const name = String(
        info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      ).toLowerCase();
      const software = /swiftshader|llvmpipe|softpipe|basic render|software/.test(name);
      const mobile = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
      const discrete = /nvidia|geforce|rtx|gtx|radeon rx|radeon pro|arc a|apple m\d/.test(name);
      tier = software ? "none" : mobile ? "low" : discrete ? "ultra" : "high";
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    tier = "none";
  }
  if (tier !== "none" && pref === "ultra") tier = "ultra";
  if (tier !== "none" && pref === "low") tier = "low";
  detected = tier;
  return tier;
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Steers render scale from measured frame time so slower GPUs stay smooth. */
export function createResolutionGovernor(
  initial: number,
  min: number,
  max: number,
  apply: (scale: number) => void
) {
  let scale = initial;
  let sum = 0;
  let n = 0;
  return {
    get scale() {
      return scale;
    },
    sample(ms: number) {
      if (ms > 250) return; // tab switch or stall, not a rendering cost
      sum += ms;
      n += 1;
      if (n < 40) return;
      const avg = sum / n;
      sum = 0;
      n = 0;
      const next =
        avg > 24 ? Math.max(min, scale * 0.82) : avg < 13 ? Math.min(max, scale * 1.08) : scale;
      if (Math.abs(next - scale) > 0.02) {
        scale = next;
        apply(scale);
      }
    },
  };
}
