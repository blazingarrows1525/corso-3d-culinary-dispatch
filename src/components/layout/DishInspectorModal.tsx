"use client";

import { Check, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { useCityNow } from "@/components/city/useCityNow";
import { PhotoLens } from "@/components/photo/PhotoLens";
import { dishPhoto, money } from "@/lib/photos";
import { temperatureAfter } from "@/lib/thermal";
import type { DishModifierOption, MenuItem } from "@/lib/types";
import { Temp } from "@/components/marketplace/DishCard";

function DishView({ dish, onClose }: { dish: MenuItem; onClose: () => void }) {
  const { addToCart, setCartOpen } = useCorso();
  const now = useCityNow();
  const [thermal, setThermal] = useState(false);
  const [minutes, setMinutes] = useState(0);
  const [mods, setMods] = useState<DishModifierOption[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [conflict, setConflict] = useState<string | null>(null);
  const photo = dishPhoto(dish.id);
  const ambient = now?.tempC ?? 12;
  const onArrival = temperatureAfter(dish.targetTempC, ambient, minutes, true);
  const total = (dish.priceCents + mods.reduce((s, m) => s + m.priceCents, 0)) * quantity;

  const add = (replace: boolean) => {
    const res = addToCart(dish, quantity, mods, notes, replace);
    if (!res.ok && res.conflictRestaurantName) {
      setConflict(res.conflictRestaurantName);
      return;
    }
    onClose();
    setCartOpen(true);
  };

  return (
    <div className="grid max-h-[100dvh] w-full overflow-y-auto bg-paper lg:h-[min(92vh,860px)] lg:max-w-[1240px] lg:grid-cols-[1.25fr_1fr] lg:overflow-hidden lg:rounded-2xl">
      <div className="on-dark relative flex min-h-[74vw] flex-col bg-night lg:min-h-0">
        <PhotoLens
          className="!absolute inset-0"
          photoUrl={photo.src}
          photoUrlLarge={photo.large}
          mapUrl={photo.map}
          label={`Heat view of ${dish.name}`}
          serveC={onArrival}
          ambientC={ambient}
          thermalAll={thermal}
          lensRadius={0.22}
          drift
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.src} srcSet={photo.srcSet} sizes="(min-width: 1024px) 55vw, 100vw" alt={dish.name} width={960} height={1200} />
        </PhotoLens>
        <div className="absolute left-4 top-4 z-10 flex overflow-hidden rounded-lg bg-paper text-ink" role="group" aria-label="View">
          {[
            [false, "Photo"],
            [true, "Heat"],
          ].map(([v, label]) => (
            <button
              key={String(label)}
              type="button"
              aria-pressed={thermal === v}
              onClick={() => setThermal(Boolean(v))}
              className="min-h-11 cursor-pointer px-4 font-semibold aria-pressed:bg-ink aria-pressed:text-white"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-0 flex-col lg:overflow-y-auto">
        <div className="flex-1 space-y-7 p-5 sm:p-8">
          <div className="space-y-3 pr-12">
            <h2 className="title-md">{dish.name}</h2>
            <p className="text-ink-2">
              {dish.restaurantName}, ready in about {dish.prepMinutes} minutes
            </p>
          </div>
          <p className="leading-relaxed text-ink-2">{dish.description}</p>

          <label className="block border-y border-line py-5">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-semibold tabular-nums">
                {minutes === 0 ? "As it leaves the kitchen" : `After ${minutes} minutes in our box`}
              </span>
              <Temp c={onArrival} className="text-xl" />
            </span>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              aria-valuetext={`${minutes} minutes, ${onArrival.toFixed(0)} degrees`}
              className="range mt-2 w-full"
            />
          </label>

          <dl className="grid grid-cols-4 gap-3 text-sm text-ink-2">
            {[
              ["Energy", `${dish.calories} kcal`],
              ["Protein", `${dish.proteinG} g`],
              ["Carbs", `${dish.carbsG} g`],
              ["Fat", `${dish.fatG} g`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="text-base font-semibold tabular-nums text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-ink-2">
            {dish.allergens.length > 0 ? (
              <>
                <strong className="text-ink">Contains</strong> {dish.allergens.join(", ")}.
              </>
            ) : (
              "No listed allergens."
            )}
            {dish.dietaryTags.length > 0 && <span className="mt-1 block">{dish.dietaryTags.join(", ")}</span>}
          </p>

          {dish.modifiers.length > 0 && (
            <fieldset>
              <legend className="mb-1 font-semibold">Extras</legend>
              {dish.modifiers.map((m) => {
                const on = mods.some((x) => x.id === m.id);
                return (
                  <label key={m.id} className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-line">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => setMods((p) => (on ? p.filter((x) => x.id !== m.id) : [...p, m]))}
                      className="peer sr-only"
                    />
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-sm border border-line-strong text-transparent peer-checked:border-ink peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="flex-1">{m.name}</span>
                    <span className="tabular-nums text-ink-2">{m.priceCents > 0 ? `+${money(m.priceCents)}` : "Free"}</span>
                  </label>
                );
              })}
            </fieldset>
          )}

          <label className="block">
            <span className="mb-1.5 block font-semibold">Note for the kitchen</span>
            <input
              id="dish-notes"
              type="text"
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="No spring onion, please"
              className="min-h-12 w-full rounded-lg border border-line-strong bg-card px-3.5 placeholder:text-ink-3"
            />
          </label>
        </div>

        <div className="sticky bottom-0 border-t border-line bg-paper p-5 sm:px-8">
          {conflict && (
            <div role="alert" className="mb-4 space-y-3 rounded-lg bg-warn/10 p-4">
              <p>
                Your bag has food from <strong>{conflict}</strong>. One rider can only visit one kitchen. Swap it for {dish.restaurantName}?
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => add(true)} className="btn btn-ink min-h-11">
                  Swap and add
                </button>
                <button type="button" onClick={() => setConflict(null)} className="btn btn-line min-h-11">
                  Keep my bag
                </button>
              </div>
            </div>
          )}
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-lg border border-line-strong">
              <button type="button" aria-label="One fewer" onClick={() => setQuantity((q) => Math.max(1, q - 1))} className="grid h-12 w-11 cursor-pointer place-items-center">
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">
                {quantity}
              </span>
              <button type="button" aria-label="One more" onClick={() => setQuantity((q) => Math.min(20, q + 1))} className="grid h-12 w-11 cursor-pointer place-items-center">
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <button type="button" onClick={() => add(false)} className="btn btn-ink flex-1">
              Add to bag, {money(total)}
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onClose}
        aria-label="Close dish"
        className="absolute right-4 top-4 z-20 grid h-11 w-11 cursor-pointer place-items-center rounded-lg bg-paper text-ink hover:bg-paper-2"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function DishInspectorModal() {
  const { inspectedDish, setInspectedDish } = useCorso();
  const ref = useRef<HTMLDialogElement>(null);
  const id = inspectedDish?.id;

  // The native dialog supplies the focus trap, Escape and focus return.
  useEffect(() => {
    const d = ref.current;
    if (d && id && !d.open) d.showModal();
  }, [id]);

  if (!inspectedDish) return null;
  const close = () => setInspectedDish(null);
  return (
    <dialog
      ref={ref}
      onClose={close}
      onClick={(e) => e.target === e.currentTarget && close()}
      aria-label={inspectedDish.name}
      className="sheet"
    >
      <DishView key={inspectedDish.id} dish={inspectedDish} onClose={close} />
    </dialog>
  );
}
