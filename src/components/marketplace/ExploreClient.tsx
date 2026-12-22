"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { DishCard } from "@/components/marketplace/DishCard";
import type { MenuItem, Model3DType, Restaurant } from "@/lib/types";

const KINDS: Array<{ id: "all" | Model3DType; label: string }> = [
  { id: "all", label: "Everything" },
  { id: "ramen", label: "Ramen" },
  { id: "pizza", label: "Pizza" },
  { id: "burger", label: "Burgers" },
  { id: "sushi", label: "Sushi" },
  { id: "bowl", label: "Bowls" },
  { id: "dessert", label: "Desserts" },
  { id: "beverage", label: "Drinks" },
];
const DIETS = [
  ["All", "Any diet"],
  ["Vegan", "Vegan"],
  ["High Protein", "High protein"],
  ["Spicy", "Spicy"],
  ["Gluten-Free", "Gluten free"],
] as const;
const FIRST = 9;

export function ExploreClient({ restaurants, menuItems }: { restaurants: Restaurant[]; menuItems: MenuItem[] }) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"all" | Model3DType>("all");
  const [diet, setDiet] = useState<string>("All");
  const [kitchen, setKitchen] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const q = search.trim().toLowerCase();
  const filtered = q !== "" || kind !== "all" || diet !== "All" || kitchen !== "all";

  const items = useMemo(
    () =>
      menuItems.filter(
        (d) =>
          (kitchen === "all" || d.restaurantId === kitchen) &&
          (kind === "all" || d.model3dType === kind) &&
          (diet === "All" || d.dietaryTags.some((t) => t.toLowerCase().includes(diet.toLowerCase()))) &&
          (q === "" || [d.name, d.description, d.restaurantName ?? ""].some((t) => t.toLowerCase().includes(q)))
      ),
    [menuItems, q, kind, diet, kitchen]
  );
  const shown = filtered || showAll ? items : items.slice(0, FIRST);
  const chosen = restaurants.find((r) => r.id === kitchen);

  return (
    <div className="wrap pb-24 pt-10 lg:pt-16">
      <div className="grid gap-6 lg:grid-cols-[1fr_minmax(280px,380px)] lg:items-end">
        <h1 className="title-xl">Menu</h1>
        <label className="relative block">
          <span className="sr-only">Search dishes and kitchens</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ramen, wagyu, pistachio"
            className="min-h-13 w-full rounded-lg border border-line-strong bg-card pl-11 pr-4 placeholder:text-ink-3"
          />
        </label>
      </div>

      <div className="sticky top-16 z-20 -mx-[var(--gutter)] mt-8 border-y border-line bg-paper px-[var(--gutter)]">
        <div className="flex items-center gap-5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Kind of food">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={kind === k.id}
              onClick={() => setKind(k.id)}
              className="min-h-14 shrink-0 cursor-pointer border-b-3 border-transparent text-ink-2 hover:text-ink aria-pressed:border-ink aria-pressed:font-semibold aria-pressed:text-ink"
            >
              {k.label}
            </button>
          ))}
          <span className="ml-auto flex shrink-0 gap-3 py-2 pl-4">
            <select aria-label="Diet" value={diet} onChange={(e) => setDiet(e.target.value)} className="min-h-11 cursor-pointer rounded-lg border border-line-strong bg-card px-3">
              {DIETS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <select aria-label="Kitchen" value={kitchen} onChange={(e) => setKitchen(e.target.value)} className="min-h-11 cursor-pointer rounded-lg border border-line-strong bg-card px-3">
              <option value="all">Every kitchen</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </span>
        </div>
      </div>

      <p className="py-6 text-ink-2" aria-live="polite">
        {items.length} {items.length === 1 ? "dish" : "dishes"}
        {chosen && (
          <>
            {" "}
            from{" "}
            <Link href={`/restaurants/${chosen.slug}`} prefetch={false} className="link font-semibold text-ink">
              {chosen.name}
            </Link>
          </>
        )}
        .<span className="pointer-coarse:hidden"> Point at a photo to see its heat.</span>
      </p>

      {items.length === 0 ? (
        <div className="space-y-5 border-t border-line py-16">
          <p className="title-md">Nothing matches that</p>
          <button
            type="button"
            className="btn btn-line"
            onClick={() => {
              setSearch("");
              setKind("all");
              setDiet("All");
              setKitchen("all");
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((d, i) => (
              <DishCard key={d.id} dish={d} priority={i === 0} headingLevel="h2" />
            ))}
          </div>
          {!filtered && !showAll && items.length > FIRST && (
            <button type="button" onClick={() => setShowAll(true)} className="btn btn-line mt-14 w-full">
              Show the other {items.length - FIRST} dishes
            </button>
          )}
        </>
      )}
    </div>
  );
}
