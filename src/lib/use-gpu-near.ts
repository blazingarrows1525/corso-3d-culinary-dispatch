"use client";

import { useEffect, useState, type RefObject } from "react";
import { QUALITY_EVENT, getGpuTier, type GpuTier } from "./gpu-runtime";

/** The graphics level to draw `host` with once it comes near the screen; null while it is far away. */
export function useGpuNear(host: RefObject<HTMLElement | null>, rootMargin: string): GpuTier | null {
  const [tier, setTier] = useState<GpuTier | null>(null);
  useEffect(() => {
    if (!host.current) return;
    let near = false;
    const update = () => setTier(near ? getGpuTier() : null);
    const io = new IntersectionObserver(
      ([entry]) => {
        near = Boolean(entry?.isIntersecting);
        update();
      },
      { rootMargin }
    );
    io.observe(host.current);
    window.addEventListener(QUALITY_EVENT, update);
    return () => {
      io.disconnect();
      window.removeEventListener(QUALITY_EVENT, update);
    };
  }, [host, rootMargin]);
  return tier;
}

export type ScenePhase = "waiting" | "live" | "evicted" | "failed";
export type SceneState = "idle" | "loading" | "live" | "off";

/** What the page should show for a scene: its photograph, a loading note, or the scene itself. */
export function sceneState(tier: GpuTier | null, phase: ScenePhase): SceneState {
  if (tier === "none" || phase === "failed") return "off";
  if (tier === null || phase === "evicted") return "idle";
  return phase === "live" ? "live" : "loading";
}
