"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import {
  Flame,
  Layers,
  RotateCw,
  Scan,
  ShieldAlert,
  Sparkles,
  Thermometer,
  X,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { DishModifierOption, MenuItem } from "@/lib/types";

const LazyDishShowcase3D = dynamic(
  () => import("@/components/three/DishShowcase3D").then((m) => m.DishShowcase3D),
  { ssr: false }
);

function DishInspectorBody({
  dish,
  onClose,
}: {
  dish: MenuItem;
  onClose: () => void;
}) {
  const { addToCart, setCartOpen } = useCorso();
  const [exploded, setExploded] = useState(false);
  const [showThermalAura, setShowThermalAura] = useState(true);
  const [autoSpin, setAutoSpin] = useState(false);
  const [wireframeXray, setWireframeXray] = useState(false);
  const [selectedMods, setSelectedMods] = useState<DishModifierOption[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [conflictPrompt, setConflictPrompt] = useState<string | null>(null);

  const toggleMod = (mod: DishModifierOption) => {
    setSelectedMods((prev) =>
      prev.some((m) => m.id === mod.id)
        ? prev.filter((m) => m.id !== mod.id)
        : [...prev, mod]
    );
  };

  const modSum = selectedMods.reduce((s, m) => s + m.priceCents, 0);
  const totalCents = (dish.priceCents + modSum) * quantity;

  const handleAdd = (replaceKitchen = false) => {
    const res = addToCart(dish, quantity, selectedMods, notes, replaceKitchen);
    if (!res.ok && res.conflictRestaurantName) {
      setConflictPrompt(res.conflictRestaurantName);
      return;
    }
    onClose();
    setCartOpen(true);
  };

  return (
    <div
      className="relative grid w-full max-w-5xl max-h-[92vh] overflow-y-auto lg:grid-cols-12 rounded-3xl border border-white/15 bg-[#0e1017] shadow-2xl"
      role="dialog"
      aria-label={`3D Dish Inspector: ${dish.name}`}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close 3D Inspector"
        className="absolute right-4 top-4 z-20 rounded-xl border border-white/15 bg-[#12151f]/90 p-2.5 text-[#f5f1e8] hover:bg-white/15 min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
      >
        <X className="h-5 w-5" />
      </button>

      {/* Left 3D Stage */}
      <div className="lg:col-span-7 min-w-0 bg-[#090b10] p-4 sm:p-6 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2 pr-12">
          <div>
            <span className="font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#22d3a6]">
              Interactive WebGL 3D Specimen • Drag to Orbit
            </span>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#f5f1e8]">
              {dish.name}
            </h2>
          </div>
        </div>

        <div className="my-3 relative">
          <LazyDishShowcase3D
            modelType={dish.model3dType}
            config={dish.model3dConfig}
            targetTempC={dish.targetTempC}
            exploded={exploded}
            showThermalAura={showThermalAura}
            autoSpin={autoSpin}
            wireframeXray={wireframeXray}
            heightClass="h-[290px] sm:h-[360px]"
            dishName={dish.name}
          />
        </div>

        {/* 3D Controls & Exploded Layers Legend */}
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setExploded((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium border transition min-h-[40px] cursor-pointer ${
                exploded
                  ? "bg-[#ff6b2c] text-[#08090c] border-[#ff6b2c]"
                  : "bg-white/6 text-[#f5f1e8] border-white/15 hover:bg-white/12"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{exploded ? "Collapse Layers" : "Explode 3D Layers"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowThermalAura((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium border transition min-h-[40px] cursor-pointer ${
                showThermalAura
                  ? "bg-[#22d3a6]/15 text-[#22d3a6] border-[#22d3a6]/40"
                  : "bg-white/6 text-[#b7b3a8] border-white/15"
              }`}
            >
              <Thermometer className="h-3.5 w-3.5" />
              <span>Thermal Aura ({dish.targetTempC}°C)</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoSpin((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium border transition min-h-[40px] cursor-pointer ${
                autoSpin
                  ? "bg-white/12 text-[#f5f1e8] border-white/25"
                  : "bg-white/5 text-[#b7b3a8] border-white/10"
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>{autoSpin ? "Spin On" : "Spin Off"}</span>
            </button>

            <button
              type="button"
              data-testid="dish-xray-toggle"
              onClick={() => setWireframeXray((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium border transition min-h-[40px] cursor-pointer ${
                wireframeXray
                  ? "bg-[#22d3a6] text-[#08090c] border-[#22d3a6]"
                  : "bg-white/5 text-[#b7b3a8] border-white/10 hover:text-white"
              }`}
            >
              <Scan className="h-3.5 w-3.5" />
              <span>{wireframeXray ? "X-Ray Blueprint On" : "X-Ray Blueprint"}</span>
            </button>
          </div>

          {dish.model3dConfig.explodedLayers?.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-white/4 p-3">
              <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#b7b3a8] mb-1.5">
                Sculpted Culinary Layers (Top → Base)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {dish.model3dConfig.explodedLayers.map((layer, idx) => (
                  <span
                    key={layer}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-[#f5f1e8]"
                  >
                    <span className="font-mono-tech text-[#ff6b2c]">0{idx + 1}</span>
                    <span>{layer}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Specs & Customization */}
      <div className="lg:col-span-5 min-w-0 p-5 sm:p-6 flex flex-col justify-between space-y-5">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5 pr-10">
            {dish.dietaryTags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-[#22d3a6]/30 bg-[#22d3a6]/10 px-2.5 py-0.5 text-[11px] text-[#22d3a6]"
              >
                {tag}
              </span>
            ))}
          </div>

          <p className="text-sm leading-relaxed text-[#b7b3a8]">
            {dish.description}
          </p>

          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-xl border border-white/10 bg-white/4 p-2.5 text-center">
              <div className="font-mono-tech text-sm font-bold text-[#f5f1e8]">
                {dish.calories}
              </div>
              <div className="text-[10px] text-[#b0aca0] uppercase">kcal</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/4 p-2.5 text-center">
              <div className="font-mono-tech text-sm font-bold text-[#22d3a6]">
                {dish.proteinG}g
              </div>
              <div className="text-[10px] text-[#b0aca0] uppercase">Protein</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/4 p-2.5 text-center">
              <div className="font-mono-tech text-sm font-bold text-[#f5f1e8]">
                {dish.carbsG}g
              </div>
              <div className="text-[10px] text-[#b0aca0] uppercase">Carbs</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/4 p-2.5 text-center">
              <div className="font-mono-tech text-sm font-bold text-[#ff6b2c]">
                {dish.targetTempC}°C
              </div>
              <div className="text-[10px] text-[#b0aca0] uppercase">Target</div>
            </div>
          </div>

          {dish.allergens.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-[#f5b942]/30 bg-[#f5b942]/10 px-3 py-2 text-xs text-[#f5b942]">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Allergens: {dish.allergens.join(", ")}</span>
            </div>
          )}

          {dish.modifiers.length > 0 && (
            <div className="space-y-2">
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[#b7b3a8]">
                Chef Customizations
              </div>
              <div className="space-y-2">
                {dish.modifiers.map((mod) => {
                  const checked = selectedMods.some((m) => m.id === mod.id);
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => toggleMod(mod)}
                      className={`w-full flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition min-h-[42px] cursor-pointer ${
                        checked
                          ? "border-[#ff6b2c] bg-[#ff6b2c]/12 text-[#f5f1e8]"
                          : "border-white/10 bg-white/4 text-[#b7b3a8] hover:border-white/25"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Sparkles className="h-3.5 w-3.5 text-[#ff6b2c]" />
                        {mod.name}
                      </span>
                      <span className="font-mono-tech font-semibold text-[#f5f1e8]">
                        {mod.priceCents > 0
                          ? `+$${(mod.priceCents / 100).toFixed(2)}`
                          : "Included"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="dish-notes"
              className="block font-mono-tech text-[11px] uppercase tracking-wider text-[#b7b3a8] mb-1.5"
            >
              Kitchen Prep Notes (Optional)
            </label>
            <input
              id="dish-notes"
              type="text"
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. extra broth seal, light spice..."
              className="w-full rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-xs text-[#f5f1e8] placeholder:text-[#b0aca0] focus:border-[#ff6b2c] focus:outline-none"
            />
          </div>
        </div>

        {conflictPrompt && (
          <div className="rounded-xl border border-[#f5b942]/40 bg-[#f5b942]/12 p-3 text-xs space-y-2">
            <p className="text-[#f5b942]">
              Your active pod contains items from <strong>{conflictPrompt}</strong>.
              Replace pod with {dish.restaurantName}?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleAdd(true)}
                className="rounded-lg bg-[#f5b942] px-3 py-1.5 font-semibold text-[#08090c] cursor-pointer"
              >
                Replace Pod & Add
              </button>
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                className="rounded-lg border border-white/20 px-3 py-1.5 text-[#f5f1e8] cursor-pointer"
              >
                Keep Current
              </button>
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-white/10 flex items-center gap-3">
          <div className="inline-flex items-center rounded-xl border border-white/15 bg-white/5">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="px-3 py-2.5 text-sm font-bold text-[#b7b3a8] hover:text-white min-h-[44px] cursor-pointer"
            >
              -
            </button>
            <span className="px-2 font-mono-tech text-sm font-semibold">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              className="px-3 py-2.5 text-sm font-bold text-[#b7b3a8] hover:text-white min-h-[44px] cursor-pointer"
            >
              +
            </button>
          </div>
          <button
            type="button"
            onClick={() => handleAdd(false)}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#ff6b2c] px-4 py-3 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] transition ember-glow min-h-[44px] cursor-pointer"
          >
            <Flame className="h-4 w-4" />
            <span>Add to Pod • ${(totalCents / 100).toFixed(2)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function DishInspectorModal() {
  const { inspectedDish, setInspectedDish } = useCorso();
  if (!inspectedDish) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-md">
      <DishInspectorBody
        key={inspectedDish.id}
        dish={inspectedDish}
        onClose={() => setInspectedDish(null)}
      />
    </div>
  );
}
