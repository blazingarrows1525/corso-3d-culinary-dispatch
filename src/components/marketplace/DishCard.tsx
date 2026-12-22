"use client";

import { Plus } from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { PhotoLens } from "@/components/photo/PhotoLens";
import { dishPhoto, money } from "@/lib/photos";
import { thermalCss } from "@/lib/thermal";
import type { MenuItem } from "@/lib/types";

export function Temp({ c, className = "" }: { c: number; className?: string }) {
  return (
    <span className={`temp ${className}`} style={{ ["--t" as string]: thermalCss(c) }}>
      {c.toFixed(1).replace(/\.0$/, "")} °C
    </span>
  );
}

/** A dish as it is sold everywhere on the site: photo, name, price, serving temperature. */
export function DishCard({
  dish,
  sizes = "(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 92vw",
  aspect = "aspect-[4/5]",
  priority = false,
  showKitchen = true,
  headingLevel: H = "h3",
}: {
  dish: MenuItem;
  sizes?: string;
  aspect?: string;
  priority?: boolean;
  showKitchen?: boolean;
  headingLevel?: "h2" | "h3";
}) {
  const { addToCart, setCartOpen, setInspectedDish } = useCorso();
  const photo = dishPhoto(dish.id);
  const open = () => setInspectedDish(dish);

  return (
    <article className="group flex min-w-0 flex-col">
      <div className="cursor-pointer" onClick={open}>
        <PhotoLens
          className={`${aspect} w-full rounded-lg`}
          photoUrl={photo.src}
          photoUrlLarge={photo.large}
          mapUrl={photo.map}
          label={`Heat view of ${dish.name}`}
          serveC={dish.targetTempC}
          start="hover"
          lensRadius={0.26}
          focusable={false}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.src}
            srcSet={photo.srcSet}
            sizes={sizes}
            alt={dish.name}
            width={640}
            height={800}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
          />
        </PhotoLens>
      </div>
      <div className="flex items-start justify-between gap-3 pt-3">
        <H className="min-w-0 text-[1.0625rem] font-semibold leading-snug tracking-[-0.015em]">
          <button type="button" onClick={open} className="cursor-pointer text-left hover:underline hover:underline-offset-4">
            {dish.name}
          </button>
        </H>
        <span className="shrink-0 font-semibold tabular-nums">{money(dish.priceCents)}</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-3 text-[0.9375rem] text-ink-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <Temp c={dish.targetTempC} className="text-ink" />
          {showKitchen && dish.restaurantName && <span className="truncate">{dish.restaurantName}</span>}
        </span>
        <button
          type="button"
          aria-label={`Add ${dish.name} to your bag`}
          onClick={() => {
            // A different kitchen needs a decision, which the dish view asks for.
            if (addToCart(dish, 1, [], "", false).ok) setCartOpen(true);
            else open();
          }}
          className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line-strong text-ink transition-colors hover:bg-ink hover:text-white"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
