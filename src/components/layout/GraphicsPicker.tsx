"use client";

import { useSyncExternalStore } from "react";
import { QUALITY_EVENT, getQualityPreference, setQualityPreference, type QualityPreference } from "@/lib/gpu-runtime";

const subscribe = (fn: () => void) => {
  window.addEventListener(QUALITY_EVENT, fn);
  return () => window.removeEventListener(QUALITY_EVENT, fn);
};

/** Lets people trade 3D detail for battery, or turn it off. */
export function GraphicsPicker() {
  const value = useSyncExternalStore<QualityPreference>(subscribe, getQualityPreference, () => "auto");
  return (
    <label className="flex flex-wrap items-center gap-3">
      <span>3D graphics</span>
      <select
        value={value}
        onChange={(e) => setQualityPreference(e.target.value as QualityPreference)}
        className="min-h-11 cursor-pointer rounded-lg border border-white/35 bg-night px-3 text-white"
      >
        <option value="auto">Automatic</option>
        <option value="ultra">Highest</option>
        <option value="low">Battery saver</option>
        <option value="off">Photos only</option>
      </select>
    </label>
  );
}
