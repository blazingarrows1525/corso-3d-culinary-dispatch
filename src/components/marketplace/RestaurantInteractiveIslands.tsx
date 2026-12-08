"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Box, Plus, Sparkles } from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { MenuItem } from "@/lib/types";

const LazyDishShowcase3D = dynamic(
  () => import("@/components/three/DishShowcase3D").then((m) => m.DishShowcase3D),
  { ssr: false }
);

export function RestaurantHero3DController({
  heroDish,
  posterSlot,
}: {
  heroDish: MenuItem;
  posterSlot: React.ReactNode;
}) {
  const [hero3dActive, setHero3dActive] = useState(false);
  const [exploded, setExploded] = useState(false);

  return (
    <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#080a0f] p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6]">
          Flagship 3D Specimen: {heroDish.name}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setHero3dActive(true);
              setExploded((v) => !v);
            }}
            className="min-h-[36px] rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-[#f5f1e8] hover:bg-white/12 cursor-pointer"
          >
            {exploded ? "Collapse 3D" : "Explode 3D"}
          </button>
          {!hero3dActive && (
            <button
              type="button"
              onClick={() => setHero3dActive(true)}
              className="min-h-[36px] rounded-lg bg-[#22d3a6] px-3 py-1.5 text-xs font-semibold text-[#08090c] hover:bg-[#38e2b7] cursor-pointer"
            >
              Launch 3D
            </button>
          )}
        </div>
      </div>

      {hero3dActive ? (
        <LazyDishShowcase3D
          modelType={heroDish.model3dType}
          config={heroDish.model3dConfig}
          targetTempC={heroDish.targetTempC}
          exploded={exploded}
          heightClass="h-[260px]"
          compact
          dishName={heroDish.name}
        />
      ) : (
        <div className="relative h-[260px] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0b0e16]">
          {posterSlot}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090c]/80 via-transparent to-transparent" />
          <button
            type="button"
            onClick={() => setHero3dActive(true)}
            className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-[#08090c]/90 px-3.5 py-2 text-xs font-medium text-[#f5f1e8] hover:border-[#22d3a6] cursor-pointer min-h-[38px]"
          >
            <Box className="h-3.5 w-3.5 text-[#22d3a6]" />
            <span>Orbit Interactive GLTF</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function MenuCardActionButtons({ item }: { item: MenuItem }) {
  const { setInspectedDish, addToCart, setCartOpen } = useCorso();

  const handleQuickAdd = () => {
    const res = addToCart(item, 1, [], "", false);
    if (!res.ok) {
      setInspectedDish(item);
    } else {
      setCartOpen(true);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => setInspectedDish(item)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 px-3 py-2 text-xs font-medium text-[#22d3a6] hover:bg-[#22d3a6]/20 min-h-[40px] cursor-pointer"
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>Inspect 3D</span>
      </button>
      <button
        type="button"
        onClick={handleQuickAdd}
        className="inline-flex items-center gap-1 rounded-xl bg-[#ff6b2c] px-4 py-2 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[40px] cursor-pointer"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>Add</span>
      </button>
    </div>
  );
}
