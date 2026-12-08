"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  Bot,
  Box,
  Compass,
  Cpu,
  Flame,
  Headphones,
  Layers,
  Lock,
  MapPin,
  Radio,
  ShieldCheck,
  Sparkles,
  Star,
  Thermometer,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { DishShowcase3D } from "@/components/three/DishShowcase3D";
import {
  LandingHeroScene3D,
  type LandingHeroMode,
} from "@/components/three/LandingHeroScene3D";
import type { MenuItem, Restaurant } from "@/lib/types";

interface LandingClientProps {
  restaurants: Restaurant[];
  featuredDishes: MenuItem[];
  telemetrySummary: {
    activeKitchens: number;
    totalOrders: number;
    activeDeliveries: number;
    deliveredVerified: number;
    verifiedEvidenceNodes: number;
  };
}

export function LandingClient({
  restaurants,
  featuredDishes,
  telemetrySummary,
}: LandingClientProps) {
  const { setInspectedDish, openConcierge, addToCart, setCartOpen } = useCorso();
  const [heroMode, setHeroMode] = useState<LandingHeroMode>("dispatch");
  const [selectedDishIdx, setSelectedDishIdx] = useState(0);
  const [exploded, setExploded] = useState(false);

  const activeDish = featuredDishes[selectedDishIdx] || featuredDishes[0];

  const handleQuickAdd = (dish: MenuItem) => {
    const res = addToCart(dish, 1, [], "", false);
    if (!res.ok) {
      setInspectedDish(dish);
    } else {
      setCartOpen(true);
    }
  };

  return (
    <div className="flex flex-col">
      {/* LIVE 3D HERO STAGE */}
      <section className="relative min-h-[82vh] flex items-center overflow-hidden border-b border-white/10">
        <LandingHeroScene3D mode={heroMode} />

        {/* Readability vignette so typography stays crisp while letting 3D scene shine on the right */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08090c]/88 via-[#08090c]/32 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#08090c] to-transparent" />

        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 lg:py-20">
          <div className="grid gap-10 lg:grid-cols-12 items-end">
            <div className="lg:col-span-7 min-w-0 space-y-6">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[#22d3a6]/35 bg-[#0e1417]/85 px-3.5 py-1.5 backdrop-blur-md">
                <span className="h-2 w-2 rounded-full bg-[#22d3a6] animate-pulse" />
                <span className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#22d3a6]">
                  Live 3D Dispatch Grid • {telemetrySummary.activeKitchens} Kitchens •{" "}
                  {telemetrySummary.verifiedEvidenceNodes} Crypto Evidence Nodes
                </span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-[#f5f1e8] leading-[1.06]">
                Culinary Craft,{" "}
                <span className="text-[#ff6b2c] italic font-normal">
                  Proven in Real-Time 3D.
                </span>
              </h1>

              <p className="max-w-xl text-base sm:text-lg text-[#d2cec2] leading-relaxed">
                Explore sculpted 3D dishes before ordering, track every courier pod
                across a live 3D cityscape, verify SHA-256 thermal & gyroscopic
                evidence, and talk seamlessly to AI or live Human Specialists.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/explore"
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#ff6b2c] px-6 py-3.5 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] transition ember-glow min-h-[48px]"
                >
                  <Compass className="h-4 w-4" />
                  <span>Explore 3D Kitchens</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <Link
                  href="/orders/ORD-2026-9041"
                  className="inline-flex items-center gap-2 rounded-2xl border border-[#22d3a6]/45 bg-[#0e1517]/85 px-5 py-3.5 text-sm font-semibold text-[#22d3a6] hover:bg-[#22d3a6]/15 transition backdrop-blur-md min-h-[48px]"
                >
                  <Radio className="h-4 w-4 animate-pulse" />
                  <span>Track Live 3D Order #9041</span>
                </Link>

                <button
                  type="button"
                  onClick={() => openConcierge("ai")}
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/20 bg-white/8 px-5 py-3.5 text-sm font-medium text-[#f5f1e8] hover:bg-white/14 transition backdrop-blur-md min-h-[48px] cursor-pointer"
                >
                  <Headphones className="h-4 w-4 text-[#ff6b2c]" />
                  <span>AI & Human Chat</span>
                </button>
              </div>
            </div>

            {/* Interactive 3D Hero Camera Mode Control Panel */}
            <div className="lg:col-span-5 min-w-0 lg:justify-self-end w-full max-w-md">
              <div className="glass-panel rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#b7b3a8]">
                    3D Live Viewport Controller
                  </span>
                  <span className="font-mono-tech text-[10px] text-[#22d3a6]">
                    WebGL 60Hz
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
                        onClick={() => setHeroMode(m.id as LandingHeroMode)}
                        className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-medium transition min-h-[54px] cursor-pointer ${
                          active
                            ? "border-[#ff6b2c] bg-[#ff6b2c]/18 text-[#f5f1e8]"
                            : "border-white/10 bg-black/35 text-[#b7b3a8] hover:text-white"
                        }`}
                      >
                        <Icon className="h-4 w-4 text-[#ff6b2c]" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10 text-center">
                  <div>
                    <div className="font-mono-tech text-sm font-bold text-[#f5f1e8]">
                      99.4%
                    </div>
                    <div className="text-[10px] text-[#7b7973]">Thermal Hold</div>
                  </div>
                  <div>
                    <div className="font-mono-tech text-sm font-bold text-[#22d3a6]">
                      SHA-256
                    </div>
                    <div className="text-[10px] text-[#7b7973]">Custody Chain</div>
                  </div>
                  <div>
                    <div className="font-mono-tech text-sm font-bold text-[#f5b942]">
                      &lt; 24m
                    </div>
                    <div className="text-[10px] text-[#7b7973]">Median ETA</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* INTERACTIVE 3D DISH STUDIO */}
      {activeDish && (
        <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#ff6b2c]">
                Interactive 3D Culinary Specimens
              </span>
              <h2 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-[#f5f1e8]">
                Rotate, Explode & Inspect Every Layer Before Ordering
              </h2>
            </div>
            <Link
              href="/explore"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#22d3a6] hover:underline"
            >
              <span>View all 20 3D dishes</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-6 lg:grid-cols-12 rounded-3xl border border-white/12 bg-[#101219] p-5 sm:p-8">
            {/* Dish Selector Pills */}
            <div className="lg:col-span-4 min-w-0 space-y-3">
              {featuredDishes.map((dish, idx) => {
                const selected = dish.id === activeDish.id;
                return (
                  <button
                    key={dish.id}
                    type="button"
                    onClick={() => setSelectedDishIdx(idx)}
                    className={`w-full rounded-2xl border p-4 text-left transition cursor-pointer ${
                      selected
                        ? "border-[#ff6b2c] bg-[#ff6b2c]/12"
                        : "border-white/10 bg-white/3 hover:border-white/25"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6]">
                        {dish.restaurantName}
                      </span>
                      <span className="font-mono-tech text-xs font-semibold text-[#f5f1e8]">
                        ${(dish.priceCents / 100).toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1 font-medium text-sm text-[#f5f1e8]">
                      {dish.name}
                    </div>
                    <div className="mt-1.5 flex items-center gap-3 text-[11px] text-[#b7b3a8]">
                      <span>{dish.targetTempC}°C target</span>
                      <span>•</span>
                      <span>{dish.proteinG}g protein</span>
                      <span>•</span>
                      <span className="uppercase">{dish.model3dType} 3D</span>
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
                    onClick={() => setExploded((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition min-h-[40px] cursor-pointer ${
                      exploded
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
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/6 px-3.5 py-2 text-xs font-medium text-[#f5f1e8] hover:bg-white/12 min-h-[40px] cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#22d3a6]" />
                    <span>Customize & Macros</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickAdd(activeDish)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff6b2c] px-4 py-2 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[40px] cursor-pointer"
                  >
                    <span>Add • ${(activeDish.priceCents / 100).toFixed(2)}</span>
                  </button>
                </div>
              </div>

              <DishShowcase3D
                modelType={activeDish.model3dType}
                config={activeDish.model3dConfig}
                targetTempC={activeDish.targetTempC}
                exploded={exploded}
                showThermalAura
                autoSpin
                heightClass="h-[320px] sm:h-[380px]"
              />
            </div>
          </div>
        </section>
      )}

      {/* 3D VISUALISTIC GRAPHICAL EVIDENCES SECTION */}
      <section className="border-y border-white/10 bg-[#0c0e14] py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-2xl mb-10">
            <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#22d3a6]">
              Verifiable End-to-End Evidence Architecture
            </span>
            <h2 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-[#f5f1e8]">
              Four 3D Visualistic Evidence Twins for Every Order
            </h2>
            <p className="mt-2 text-sm text-[#b7b3a8]">
              Every transition from kitchen sear to doorstep LiDAR confirmation is
              rendered in 3D and chained via HMAC-SHA256 digests so nothing is
              taken on blind faith.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                step: "01",
                title: "3D Kitchen & Thermal Vault",
                desc: "Inspect live chef station prep and NFC smart tamper clasp sealing at target core °C.",
                icon: Lock,
                color: "#ff6b2c",
                href: "/orders/ORD-2026-9038",
                cta: "View Prep Twin",
              },
              {
                step: "02",
                title: "3D Urban Vector Route",
                desc: "Follow courier pods moving across a 3D city grid with Follow, Orbital, and Drop-Zone cameras.",
                icon: Radio,
                color: "#3b82f6",
                href: "/orders/ORD-2026-9041",
                cta: "View Live Transit",
              },
              {
                step: "03",
                title: "3D Thermal & Tilt Graph",
                desc: "Interactive 3D telemetry matrix plotting temperature stability, gyroscopic tilt, and speed.",
                icon: Thermometer,
                color: "#22d3a6",
                href: "/orders/ORD-2026-9041",
                cta: "Inspect 3D Graph",
              },
              {
                step: "04",
                title: "3D LiDAR Drop-Zone PoD",
                desc: "Calibrated 3D parcel bounding scan, doorstep placement coordinates, and verified 4-digit OTP.",
                icon: Box,
                color: "#f5b942",
                href: "/orders/ORD-2026-8994",
                cta: "Inspect Delivered PoD",
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.step}
                  className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#12151e] p-5 hover:border-white/25 transition"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono-tech text-xs font-bold text-[#7b7973]">
                        EVIDENCE {card.step}
                      </span>
                      <span
                        className="rounded-xl p-2"
                        style={{
                          backgroundColor: `${card.color}20`,
                          color: card.color,
                        }}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-lg font-semibold text-[#f5f1e8]">
                      {card.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#b7b3a8]">
                      {card.desc}
                    </p>
                  </div>

                  <Link
                    href={card.href}
                    className="mt-5 inline-flex items-center gap-1.5 font-mono-tech text-xs font-semibold hover:underline"
                    style={{ color: card.color }}
                  >
                    <span>{card.cta}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* AI CHATBOT + HUMAN CHATBOT INTERFACE BAND */}
      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-[#ff6b2c]/30 bg-gradient-to-br from-[#171419] to-[#101219] p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6b2c]/40 bg-[#ff6b2c]/12 px-3 py-1 text-xs font-medium text-[#ff6b2c]">
                <Bot className="h-3.5 w-3.5" />
                <span>CORSO AI Culinary & Dispatch Concierge</span>
              </div>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#f5f1e8]">
                Context-Aware AI Assistant with Live Order & Menu Tools
              </h3>
              <p className="text-sm text-[#b7b3a8] leading-relaxed">
                Ask about live thermal readings, delivery OTPs, macro-filtered 3D
                dishes, allergen safety, or active promo codes. Outputs interactive
                cards that launch 3D inspection or open live tracking directly.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => openConcierge("ai")}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ff6b2c] px-5 py-3 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[44px] cursor-pointer"
              >
                <Cpu className="h-4 w-4" />
                <span>Launch AI Concierge</span>
              </button>
              <Link
                href="/support"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-xs font-medium text-[#f5f1e8] hover:bg-white/10 min-h-[44px]"
              >
                <span>Open Full Support Hub</span>
              </Link>
            </div>
          </div>

          <div className="rounded-3xl border border-[#22d3a6]/30 bg-gradient-to-br from-[#0f191a] to-[#101219] p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#22d3a6]/40 bg-[#22d3a6]/12 px-3 py-1 text-xs font-medium text-[#22d3a6]">
                <Headphones className="h-3.5 w-3.5" />
                <span>Live Human Support Interface & Agent Console</span>
              </div>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#f5f1e8]">
                1-Click AI Escalation to Real-Time Human Specialists
              </h3>
              <p className="text-sm text-[#b7b3a8] leading-relaxed">
                Seamless handoff preserves your AI transcript and attaches live
                3D thermal telemetry automatically. Human specialists reply in real
                time via SSE from the dedicated Agent Console with internal notes
                and resolution macros.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => openConcierge("human")}
                className="inline-flex items-center gap-2 rounded-xl bg-[#22d3a6] px-5 py-3 text-xs font-semibold text-[#08090c] hover:bg-[#38e2b7] min-h-[44px] cursor-pointer"
              >
                <Headphones className="h-4 w-4" />
                <span>Message Human Specialist</span>
              </button>
              <Link
                href="/agent-console"
                className="inline-flex items-center gap-2 rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 px-5 py-3 text-xs font-medium text-[#22d3a6] hover:bg-[#22d3a6]/20 min-h-[44px]"
              >
                <span>Open Human Agent Console</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* CURATED RESTAURANTS */}
      <section className="border-t border-white/10 bg-[#0b0d13] py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#ff6b2c]">
                Partner Kitchen Telemetry Hubs
              </span>
              <h2 className="mt-1 font-display text-3xl font-semibold text-[#f5f1e8]">
                Curated District Kitchens
              </h2>
            </div>
            <Link
              href="/explore"
              className="text-sm font-medium text-[#ff6b2c] hover:underline inline-flex items-center gap-1"
            >
              <span>Browse all dishes</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((r) => (
              <Link
                key={r.id}
                href={`/restaurants/${r.slug}`}
                className="group rounded-2xl border border-white/10 bg-[#12151e] p-5 hover:border-white/25 transition flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="rounded-full px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-wider"
                      style={{
                        backgroundColor: `${r.accentColor}20`,
                        color: r.accentColor,
                      }}
                    >
                      {r.district}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-tech text-xs text-[#f5b942]">
                      <Star className="h-3.5 w-3.5 fill-[#f5b942]" />
                      {r.rating.toFixed(2)} ({r.reviewCount})
                    </span>
                  </div>

                  <h3 className="font-display text-xl font-semibold text-[#f5f1e8] group-hover:text-[#ff6b2c] transition">
                    {r.name}
                  </h3>
                  <p className="text-xs font-medium text-[#22d3a6]">{r.cuisine}</p>
                  <p className="text-xs text-[#b7b3a8] leading-relaxed">
                    {r.tagline}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-white/10 text-[11px] font-mono-tech text-[#b7b3a8]">
                  <span>
                    {r.etaMin}-{r.etaMax} min
                  </span>
                  <span className="text-[#22d3a6]">{r.thermalBadge}</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
