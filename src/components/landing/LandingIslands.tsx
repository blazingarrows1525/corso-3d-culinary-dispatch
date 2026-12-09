"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Cpu,
  Flame,
  Headphones,
  MapPin,
  Radio,
  ShieldCheck,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { LandingHeroMode } from "@/components/three/LandingHeroScene3D";

const LazyLandingHeroScene3D = dynamic(
  () => import("@/components/three/LandingHeroScene3D").then((m) => m.LandingHeroScene3D),
  { ssr: false }
);

export const LandingDishSpotlight = dynamic(
  () => import("./LandingDishSpotlight").then((m) => m.LandingDishSpotlight),
  { ssr: true }
);

export function LandingHeroActions() {
  const { user, openConcierge } = useCorso();
  return (
    <>
      <Link
        href={user ? "/orders" : "/auth"}
        prefetch={false}
        className="inline-flex items-center gap-2 rounded-2xl border border-[#22d3a6]/45 bg-[#0e1517]/95 px-5 py-3.5 text-sm font-semibold text-[#22d3a6] hover:bg-[#22d3a6]/15 transition min-h-[48px]"
      >
        <Radio className="h-4 w-4" />
        <span>{user ? "Track Live Orders" : "Launch Demo Sandbox"}</span>
      </Link>

      <button
        type="button"
        onClick={() => openConcierge("ai")}
        className="inline-flex items-center gap-2 rounded-2xl border border-white/20 bg-[#12151e]/95 px-5 py-3.5 text-sm font-medium text-[#f5f1e8] hover:bg-white/14 transition min-h-[48px] cursor-pointer"
      >
        <Headphones className="h-4 w-4 text-[#ff6b2c]" />
        <span>AI &amp; Human Chat</span>
      </button>
    </>
  );
}

export function LandingHeroController({
  telemetrySummary,
}: {
  telemetrySummary: {
    activeKitchens: number;
    activeDeliveries: number;
    verifiedEvidenceNodes: number;
  };
}) {
  const [heroMode, setHeroMode] = useState<LandingHeroMode>("dispatch");
  const [hero3dActive, setHero3dActive] = useState(false);

  useEffect(() => {
    const onSpotlightClaim = () => setHero3dActive(false);
    window.addEventListener("corso:spotlight-3d-active", onSpotlightClaim);
    return () => window.removeEventListener("corso:spotlight-3d-active", onSpotlightClaim);
  }, []);

  const portalEl =
    hero3dActive && typeof document !== "undefined"
      ? document.getElementById("hero-3d-slot")
      : null;

  return (
    <>
      {hero3dActive && portalEl
        ? createPortal(<LazyLandingHeroScene3D mode={heroMode} />, portalEl)
        : null}

      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#b7b3a8]">
            3D Live Viewport Controller
          </span>
          <span className="font-mono-tech text-[10px] text-[#22d3a6]">
            {hero3dActive ? "Interactive WebGL Live" : "Studio Poster • Click to Orbit"}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: "dispatch", label: "City Dispatch", icon: MapPin },
            { id: "craft", label: "Dish Craft", icon: Flame },
            { id: "thermal", label: "Thermal Chain", icon: ShieldCheck },
          ].map((m) => {
            const Icon = m.icon;
            const active = heroMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setHeroMode(m.id as LandingHeroMode);
                  setHero3dActive(true);
                  window.dispatchEvent(new Event("corso:hero-3d-active"));
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-medium transition min-h-[54px] cursor-pointer ${
                  active && hero3dActive
                    ? "border-[#ff6b2c] bg-[#ff6b2c]/18 text-[#f5f1e8]"
                    : "border-white/10 bg-black/45 text-[#d2cec2] hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 text-[#ff6b2c]" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
          <div>
            <div className="font-mono-tech text-sm font-bold text-[#f5f1e8]">
              {telemetrySummary.activeKitchens} Hubs
            </div>
            <div className="text-[11px] text-[#b0aca0]">Active Kitchens</div>
          </div>
          <div>
            <div className="font-mono-tech text-sm font-bold text-[#22d3a6]">
              {telemetrySummary.activeDeliveries} Live
            </div>
            <div className="text-[11px] text-[#b0aca0]">Courier Pods</div>
          </div>
          <div>
            <div className="font-mono-tech text-sm font-bold text-[#f5b942]">
              {telemetrySummary.verifiedEvidenceNodes} Nodes
            </div>
            <div className="text-[11px] text-[#b0aca0]">SHA-256 Chain</div>
          </div>
        </div>
      </div>
    </>
  );
}

export function LandingConciergeLaunchButton({
  channel,
}: {
  channel: "ai" | "human";
}) {
  const { openConcierge } = useCorso();
  if (channel === "ai") {
    return (
      <button
        type="button"
        onClick={() => openConcierge("ai")}
        className="inline-flex items-center gap-2 rounded-xl bg-[#ff6b2c] px-5 py-3 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[44px] cursor-pointer"
      >
        <Cpu className="h-4 w-4" />
        <span>Launch AI Concierge</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => openConcierge("human")}
      className="inline-flex items-center gap-2 rounded-xl bg-[#22d3a6] px-5 py-3 text-xs font-semibold text-[#08090c] hover:bg-[#38e2b7] min-h-[44px] cursor-pointer"
    >
      <Headphones className="h-4 w-4" />
      <span>Message Human Specialist</span>
    </button>
  );
}
