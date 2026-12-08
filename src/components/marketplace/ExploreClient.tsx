"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Box,
  Plus,
  Search,
  Sparkles,
  Star,
  Thermometer,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { MenuItem, Model3DType, Restaurant } from "@/lib/types";

interface ExploreClientProps {
  restaurants: Restaurant[];
  menuItems: MenuItem[];
}

const MODEL_FILTERS: Array<{ id: "all" | Model3DType; label: string }> = [
  { id: "all", label: "All 3D Models" },
  { id: "ramen", label: "Ramen" },
  { id: "pizza", label: "Pizza" },
  { id: "burger", label: "Burgers" },
  { id: "sushi", label: "Sushi" },
  { id: "bowl", label: "Bowls" },
  { id: "dessert", label: "Desserts" },
  { id: "beverage", label: "Elixirs" },
];

const DIETARY_CHIPS = ["All", "Vegan", "High Protein", "Spicy", "Gluten-Free", "Cold-Chain"];

function DishBlueprintArt({
  modelType,
  targetTempC,
}: {
  modelType: Model3DType;
  targetTempC: number;
}) {
  const hot = targetTempC >= 30;
  const accent = hot ? "#ff6b2c" : "#38bdf8";
  const ring = "#22d3a6";

  return (
    <div className="relative h-24 w-full overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br from-[#141925] via-[#0d1017] to-[#080a0f]">
      <div
        className="absolute -right-8 -top-8 h-28 w-28 rounded-full blur-2xl opacity-35"
        style={{ backgroundColor: accent }}
      />
      <svg
        viewBox="0 0 280 96"
        className="relative h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={`grid-${modelType}`}
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 16 0 L 0 0 0 16"
              fill="none"
              stroke="rgba(255,255,255,0.05)"
              strokeWidth="0.7"
            />
          </pattern>
        </defs>
        <rect width="280" height="96" fill={`url(#grid-${modelType})`} />
        <g transform="translate(215, 48)">
          <circle r="31" fill="none" stroke={ring} strokeOpacity="0.35" strokeDasharray="4 3" />
          <circle r="21" fill="none" stroke={accent} strokeWidth="1.5" strokeOpacity="0.85" />
          {modelType === "ramen" && (
            <>
              <ellipse cx="0" cy="4" rx="16" ry="7" fill="none" stroke="#f5f1e8" strokeWidth="1.4" />
              <path d="M-11 -4 Q-6 -12 -10 -18 M0 -5 Q5 -13 1 -20 M10 -4 Q14 -11 10 -17" fill="none" stroke={accent} strokeWidth="1.4" />
            </>
          )}
          {modelType === "pizza" && (
            <polygon points="0,-16 15,12 -15,12" fill="none" stroke={accent} strokeWidth="1.5" />
          )}
          {modelType === "burger" && (
            <>
              <path d="M-13 -3 C-13 -14 13 -14 13 -3 Z" fill="none" stroke="#f5b942" strokeWidth="1.4" />
              <line x1="-14" y1="2" x2="14" y2="2" stroke={accent} strokeWidth="2.2" />
              <line x1="-13" y1="7" x2="13" y2="7" stroke="#f5f1e8" strokeWidth="1.4" />
            </>
          )}
          {modelType === "sushi" && (
            <>
              <rect x="-15" y="-6" width="12" height="10" rx="3" fill="none" stroke={accent} strokeWidth="1.4" />
              <rect x="3" y="-6" width="12" height="10" rx="3" fill="none" stroke="#f5f1e8" strokeWidth="1.4" />
            </>
          )}
          {(modelType === "bowl" || modelType === "dessert" || modelType === "beverage") && (
            <polygon
              points="0,-15 13,-7 13,8 0,15 -13,8 -13,-7"
              fill="none"
              stroke={accent}
              strokeWidth="1.5"
            />
          )}
        </g>
        <text
          x="14"
          y="26"
          fill="#8e8b82"
          fontSize="9"
          fontFamily="monospace"
          letterSpacing="1.6"
        >
          SPECIMEN // {modelType.toUpperCase()}
        </text>
        <text x="14" y="45" fill="#f5f1e8" fontSize="11" fontFamily="monospace">
          TARGET CORE: {targetTempC}°C
        </text>
        <text x="14" y="64" fill={ring} fontSize="9.5" fontFamily="monospace">
          {hot ? "THERMAL VAULT SEAL READY" : "CRYO COLD-CHAIN ACTIVE"}
        </text>
      </svg>
    </div>
  );
}

export function ExploreClient({ restaurants, menuItems }: ExploreClientProps) {
  const { setInspectedDish, addToCart, setCartOpen } = useCorso();
  const [search, setSearch] = useState("");
  const [selectedModel, setSelectedModel] = useState<"all" | Model3DType>("all");
  const [selectedDietary, setSelectedDietary] = useState("All");
  const [selectedRestId, setSelectedRestId] = useState<string>("all");

  const filteredItems = useMemo(() => {
    return menuItems.filter((item) => {
      if (selectedRestId !== "all" && item.restaurantId !== selectedRestId) {
        return false;
      }
      if (selectedModel !== "all" && item.model3dType !== selectedModel) {
        return false;
      }
      if (
        selectedDietary !== "All" &&
        !item.dietaryTags.some((t) =>
          t.toLowerCase().includes(selectedDietary.toLowerCase())
        )
      ) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          (item.restaurantName || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [menuItems, search, selectedModel, selectedDietary, selectedRestId]);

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
      {/* Header & Search */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#ff6b2c]">
            3D Interactive Culinary Catalog
          </span>
          <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-[#f5f1e8]">
            Explore Kitchens & Inspect Every Dish in 3D
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[#b7b3a8]">
            Click <strong>Inspect 3D</strong> on any item to orbit its sculpted
            layers, view thermal delivery lock targets, check allergens, and
            customize modifiers.
          </p>
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7b7973]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ramen, wagyu, matcha..."
            aria-label="Search dishes and kitchens"
            className="w-full rounded-xl border border-white/15 bg-[#11131a] pl-10 pr-4 py-3 text-sm text-[#f5f1e8] placeholder:text-[#7b7973] focus:border-[#ff6b2c] focus:outline-none min-h-[44px]"
          />
        </div>
      </div>

      {/* Restaurants Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {restaurants.map((r) => {
          const active = selectedRestId === r.id;
          return (
            <div
              key={r.id}
              className={`rounded-2xl border p-4 transition flex flex-col justify-between space-y-3 ${
                active
                  ? "border-[#ff6b2c] bg-[#ff6b2c]/12"
                  : "border-white/10 bg-[#11131a] hover:border-white/25"
              }`}
            >
              <div>
                <div className="flex items-center justify-between text-[11px] font-mono-tech">
                  <span style={{ color: r.accentColor }}>{r.district}</span>
                  <span className="inline-flex items-center gap-0.5 text-[#f5b942]">
                    <Star className="h-3 w-3 fill-[#f5b942]" />
                    {r.rating}
                  </span>
                </div>
                <h2 className="mt-1.5 font-display text-base font-semibold text-[#f5f1e8]">
                  {r.name}
                </h2>
                <p className="mt-0.5 text-[11px] text-[#b7b3a8]">{r.cuisine}</p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedRestId((prev) => (prev === r.id ? "all" : r.id))
                  }
                  className="text-[11px] font-mono-tech font-semibold text-[#22d3a6] hover:underline cursor-pointer"
                >
                  {active ? "Show All" : "Filter Menu"}
                </button>
                <Link
                  href={`/restaurants/${r.slug}`}
                  className="inline-flex items-center gap-1 text-[11px] text-[#f5f1e8] hover:text-[#ff6b2c]"
                >
                  <span>Store</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {MODEL_FILTERS.map((mf) => (
            <button
              key={mf.id}
              type="button"
              onClick={() => setSelectedModel(mf.id)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition min-h-[40px] cursor-pointer ${
                selectedModel === mf.id
                  ? "border-[#ff6b2c] bg-[#ff6b2c] text-[#08090c]"
                  : "border-white/12 bg-white/4 text-[#b7b3a8] hover:text-white"
              }`}
            >
              {mf.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#7b7973] mr-1">
            Dietary:
          </span>
          {DIETARY_CHIPS.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedDietary(tag)}
              className={`rounded-full border px-3 py-1 text-[11px] transition cursor-pointer ${
                selectedDietary === tag
                  ? "border-[#22d3a6] bg-[#22d3a6]/15 text-[#22d3a6]"
                  : "border-white/10 bg-white/3 text-[#b7b3a8] hover:text-white"
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      {/* Menu Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 p-12 text-center text-sm text-[#b7b3a8]">
          No dishes match those filters. Try clearing search or selecting All 3D Models.
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11131a] p-5 hover:border-white/25 transition space-y-4"
            >
              <div className="space-y-2.5">
                <DishBlueprintArt
                  modelType={item.model3dType}
                  targetTempC={item.targetTempC}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6]">
                    {item.restaurantName}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/40 px-2 py-0.5 font-mono-tech text-[10px] text-[#ff6b2c]">
                    <Thermometer className="h-3 w-3" />
                    {item.targetTempC}°C
                  </span>
                </div>

                <h3 className="font-display text-xl font-semibold text-[#f5f1e8]">
                  {item.name}
                </h3>

                <p className="text-xs leading-relaxed text-[#b7b3a8] line-clamp-3">
                  {item.description}
                </p>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#ff6b2c]/12 px-2 py-0.5 font-mono-tech text-[10px] text-[#ff6b2c]">
                    <Box className="h-3 w-3" />
                    {item.model3dType.toUpperCase()} 3D
                  </span>
                  {item.dietaryTags.slice(0, 2).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-white/10 bg-white/4 px-2 py-0.5 text-[10px] text-[#b7b3a8]"
                    >
                      {tag}
                    </span>
                  ))}
                  <span className="rounded-md border border-white/10 bg-white/4 px-2 py-0.5 font-mono-tech text-[10px] text-[#b7b3a8]">
                    {item.calories} kcal • {item.proteinG}g P
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/10">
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
                    className="inline-flex items-center gap-1 rounded-xl bg-[#ff6b2c] px-3.5 py-2 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[40px] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
