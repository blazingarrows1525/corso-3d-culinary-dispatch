"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft,
  Clock,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Star,
  Thermometer,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { DishShowcase3D } from "@/components/three/DishShowcase3D";
import type { MenuItem, Restaurant } from "@/lib/types";

interface RestaurantDetailClientProps {
  restaurant: Restaurant;
  menuItems: MenuItem[];
}

export function RestaurantDetailClient({
  restaurant,
  menuItems,
}: RestaurantDetailClientProps) {
  const { setInspectedDish, addToCart, setCartOpen } = useCorso();
  const [exploded, setExploded] = useState(false);

  const heroDish = menuItems.find((m) => m.isFeatured) || menuItems[0];

  const handleQuickAdd = (item: MenuItem) => {
    const res = addToCart(item, 1, [], "", false);
    if (!res.ok) {
      setInspectedDish(item);
    } else {
      setCartOpen(true);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-10">
      <Link
        href="/explore"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b7b3a8] hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to all 3D Kitchens</span>
      </Link>

      {/* Storefront Hero */}
      <div className="grid gap-8 lg:grid-cols-12 rounded-3xl border border-white/12 bg-[#10121a] p-6 sm:p-8 items-center">
        <div className="lg:col-span-6 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-3 py-1 font-mono-tech text-[10px] uppercase tracking-wider"
              style={{
                backgroundColor: `${restaurant.accentColor}22`,
                color: restaurant.accentColor,
              }}
            >
              {restaurant.district}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#22d3a6]/35 bg-[#22d3a6]/10 px-3 py-1 font-mono-tech text-[10px] text-[#22d3a6]">
              <ShieldCheck className="h-3 w-3" />
              {restaurant.thermalBadge}
            </span>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#f5f1e8]">
            {restaurant.name}
          </h1>
          <p className="text-sm font-medium text-[#ff6b2c]">
            {restaurant.cuisine} • {restaurant.tagline}
          </p>
          <p className="text-sm text-[#b7b3a8] leading-relaxed">
            {restaurant.description}
          </p>

          <div className="flex flex-wrap gap-4 pt-2 font-mono-tech text-xs text-[#f5f1e8]">
            <span className="inline-flex items-center gap-1.5">
              <Star className="h-4 w-4 text-[#f5b942] fill-[#f5b942]" />
              {restaurant.rating} ({restaurant.reviewCount} verified)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-[#22d3a6]" />
              {restaurant.etaMin}–{restaurant.etaMax} min
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-[#ff6b2c]" />
              ${(restaurant.deliveryFeeCents / 100).toFixed(2)} dispatch
            </span>
          </div>
        </div>

        {heroDish && (
          <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#080a0f] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6]">
                Flagship 3D Specimen: {heroDish.name}
              </span>
              <button
                type="button"
                onClick={() => setExploded((v) => !v)}
                className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-[#f5f1e8] hover:bg-white/12 cursor-pointer"
              >
                {exploded ? "Collapse 3D" : "Explode 3D"}
              </button>
            </div>
            <DishShowcase3D
              modelType={heroDish.model3dType}
              config={heroDish.model3dConfig}
              targetTempC={heroDish.targetTempC}
              exploded={exploded}
              heightClass="h-[260px]"
              compact
            />
          </div>
        )}
      </div>

      {/* Full Menu */}
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-semibold text-[#f5f1e8]">
          Kitchen Menu ({menuItems.length} 3D Dishes)
        </h2>

        <div className="grid gap-5 sm:grid-cols-2">
          {menuItems.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-white/10 bg-[#11131a] p-5 flex flex-col justify-between space-y-4 hover:border-white/25 transition"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#ff6b2c]">
                    {item.category} • {item.model3dType} 3D
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono-tech text-[11px] text-[#22d3a6]">
                    <Thermometer className="h-3.5 w-3.5" />
                    {item.targetTempC}°C
                  </span>
                </div>
                <h3 className="font-display text-xl font-semibold text-[#f5f1e8]">
                  {item.name}
                </h3>
                <p className="text-xs text-[#b7b3a8] leading-relaxed">
                  {item.description}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-mono-tech text-[#b7b3a8]">
                  <span>{item.calories} kcal</span>
                  <span>•</span>
                  <span>{item.proteinG}g protein</span>
                  <span>•</span>
                  <span>Prep {item.prepMinutes}m</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/10">
                <span className="font-mono-tech text-base font-bold text-[#f5f1e8]">
                  ${(item.priceCents / 100).toFixed(2)}
                </span>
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
                    onClick={() => handleQuickAdd(item)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#ff6b2c] px-4 py-2 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[40px] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
