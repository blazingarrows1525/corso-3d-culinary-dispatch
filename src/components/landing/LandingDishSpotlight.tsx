"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Box, Layers, Sparkles } from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { MenuItem } from "@/lib/types";

const LazyDishShowcase3D = dynamic(
  () => import("@/components/three/DishShowcase3D").then((m) => m.DishShowcase3D),
  { ssr: false }
);

export function LandingDishSpotlight({
  featuredDishes,
}: {
  featuredDishes: MenuItem[];
}) {
  const { setInspectedDish, addToCart, setCartOpen } = useCorso();
  const [selectedDishIdx, setSelectedDishIdx] = useState(0);
  const [spotlight3dActive, setSpotlight3dActive] = useState(false);
  const [exploded, setExploded] = useState(false);

  const activeDish = featuredDishes[selectedDishIdx] || featuredDishes[0];

  useEffect(() => {
    const onHeroClaim = () => setSpotlight3dActive(false);
    window.addEventListener("corso:hero-3d-active", onHeroClaim);
    return () => window.removeEventListener("corso:hero-3d-active", onHeroClaim);
  }, []);

  if (!activeDish) return null;

  const handleQuickAdd = (dish: MenuItem) => {
    const res = addToCart(dish, 1, [], "", false);
    if (!res.ok) {
      setInspectedDish(dish);
    } else {
      setCartOpen(true);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12 rounded-3xl border border-white/12 bg-[#101219] p-5 sm:p-8">
      {/* Dish Selector Pills */}
      <div className="lg:col-span-4 min-w-0 space-y-2.5">
        {featuredDishes.map((dish, idx) => {
          const selected = dish.id === activeDish.id;
          return (
            <button
              key={dish.id}
              type="button"
              onClick={() => setSelectedDishIdx(idx)}
              className={`w-full rounded-2xl border p-3.5 text-left transition cursor-pointer min-h-[44px] ${
                selected
                  ? "border-[#ff6b2c] bg-[#ff6b2c]/12"
                  : "border-white/10 bg-white/3 hover:border-white/25"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                <span className="uppercase tracking-wider text-[#22d3a6]">{dish.restaurantName}</span>
                <span className="font-semibold text-[#f5f1e8]">${(dish.priceCents / 100).toFixed(2)}</span>
              </div>
              <div className="mt-1 font-medium text-sm text-[#f5f1e8]">{dish.name}</div>
              <div className="mt-1 text-[11px] text-[#b7b3a8]">
                {dish.targetTempC}°C target • {dish.proteinG}g protein • {dish.model3dType.toUpperCase()} 3D
              </div>
            </button>
          );
        })}
      </div>

      {/* Live 3D Stage */}
      <div className="lg:col-span-8 min-w-0 flex flex-col justify-between rounded-2xl border border-white/10 bg-[#080a0f] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#ff6b2c]">
              Drag to Orbit • Scroll to Zoom
            </span>
            <h3 className="font-display text-xl font-semibold text-[#f5f1e8]">
              {activeDish.name}
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setSpotlight3dActive(true);
                window.dispatchEvent(new Event("corso:spotlight-3d-active"));
                setExploded((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition min-h-[44px] cursor-pointer ${
                exploded && spotlight3dActive
                  ? "border-[#ff6b2c] bg-[#ff6b2c] text-[#08090c]"
                  : "border-white/15 bg-white/6 text-[#f5f1e8]"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{exploded ? "Collapse Layers" : "Explode Layers"}</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectedDish(activeDish)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3.5 py-2 text-xs font-medium text-[#f5f1e8] hover:bg-white/12 min-h-[44px] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#22d3a6]" />
              <span>Customize &amp; Macros</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuickAdd(activeDish)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff6b2c] px-4 py-2 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[44px] cursor-pointer"
            >
              <span>Add • ${(activeDish.priceCents / 100).toFixed(2)}</span>
            </button>
          </div>
        </div>

        {spotlight3dActive ? (
          <LazyDishShowcase3D
            modelType={activeDish.model3dType}
            config={activeDish.model3dConfig}
            targetTempC={activeDish.targetTempC}
            exploded={exploded}
            showThermalAura
            heightClass="h-[320px] sm:h-[380px]"
            dishName={activeDish.name}
          />
        ) : (
          <div className="relative h-[320px] sm:h-[380px] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0b0e16]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/posters/${activeDish.model3dType}.webp`}
              alt={`${activeDish.name} studio 3D specimen`}
              width={800}
              height={600}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090c]/85 via-transparent to-transparent" />
            <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-lg border border-white/12 bg-[#08090c]/85 px-2.5 py-1.5 font-mono-tech text-[11px] text-[#f5f1e8]">
                {activeDish.model3dType.toUpperCase()} • {activeDish.targetTempC}°C TARGET
              </span>
              <button
                type="button"
                onClick={() => {
                  setSpotlight3dActive(true);
                  window.dispatchEvent(new Event("corso:spotlight-3d-active"));
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#22d3a6] px-4 py-2 text-xs font-semibold text-[#08090c] hover:bg-[#38e2b7] cursor-pointer"
              >
                <Box className="h-3.5 w-3.5" />
                <span>Orbit 3D Model</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
