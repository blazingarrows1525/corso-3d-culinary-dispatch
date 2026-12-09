import Link from "next/link";
import { preload } from "react-dom";
import { ArrowRight, Compass } from "lucide-react";
import { getDb } from "@/lib/db";
import { listMenuItems, listRestaurants } from "@/lib/queries";
import { getCachedSsr } from "@/lib/ssr-cache";
import {
  LandingConciergeLaunchButton,
  LandingDishSpotlight,
  LandingHeroActions,
  LandingHeroController,
} from "@/components/landing/LandingIslands";
import { KitchenToDoorstepStory } from "@/components/landing/KitchenToDoorstepStory";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const payload = await getCachedSsr("page:home:v1", 60_000, async () => {
    const [restaurants, featuredDishes, db] = await Promise.all([
      listRestaurants(),
      listMenuItems({ featuredOnly: true }),
      getDb(),
    ]);

    const [stats, evCount] = await Promise.all([
      db.get(
        `SELECT
          COUNT(*) AS total_orders,
          SUM(CASE WHEN status NOT IN ('DELIVERED', 'CANCELLED') THEN 1 ELSE 0 END) AS active_orders,
          SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders
         FROM orders`
      ),
      db.get(`SELECT COUNT(*) AS count FROM order_evidence_events`),
    ]);

    return {
      restaurants,
      featuredDishes,
      telemetrySummary: {
        activeKitchens: restaurants.length,
        totalOrders: Number(stats?.total_orders ?? 0),
        activeDeliveries: Number(stats?.active_orders ?? 0),
        deliveredVerified: Number(stats?.delivered_orders ?? 0),
        verifiedEvidenceNodes: Number(evCount?.count ?? 0),
      },
    };
  });

  const { restaurants, featuredDishes, telemetrySummary } = payload;

  // The hero poster is the mobile LCP element: announce it in <head> so it starts
  // downloading before any script chunk is discovered.
  preload("/posters/hero-stage.webp", {
    as: "image",
    fetchPriority: "high",
    imageSrcSet:
      "/posters/hero-stage-640.webp 640w, /posters/hero-stage-960.webp 960w, /posters/hero-stage.webp 1280w",
    imageSizes: "(min-width: 1024px) 100vw, 420px",
  });
  const storyDish =
    featuredDishes.find((d) => d.model3dType === "ramen") ??
    featuredDishes.find((d) => d.targetTempC >= 50) ??
    featuredDishes[0];

  return (
    <div className="flex flex-col">
      {/* HERO: the dish is the subject. Poster-first (no WebGL on load); steam and the
          probe reading are compositor-only CSS, so they never delay the LCP text. */}
      <section className="hero-stage relative min-h-[86vh] flex flex-col justify-center overflow-hidden border-b border-white/10 bg-[#080a10]">
        <div className="pointer-events-none hidden lg:block absolute inset-0 z-[1] bg-gradient-to-r from-[#08090c] from-20% via-[#08090c]/55 via-42% to-transparent to-62%" />

        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 pt-10 pb-6 sm:px-6 lg:py-20">
          <div className="grid gap-8 lg:grid-cols-12 items-end">
            <div className="lg:col-span-6 min-w-0 space-y-6">
              <p className="hero-status inline-flex items-center gap-2.5 text-sm text-[#cfe9e1]">
                <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                  <span className="animate-pulse-ring absolute inset-0 rounded-full bg-[#22d3a6]" />
                  <span className="relative h-2.5 w-2.5 rounded-full bg-[#22d3a6]" />
                </span>
                {telemetrySummary.activeKitchens} kitchens cooking now, {telemetrySummary.verifiedEvidenceNodes} sealed handoffs on record
              </p>

              <h1 className="hero-title font-display text-[44px] leading-[1.02] sm:text-6xl lg:text-[76px] font-semibold tracking-[-0.02em] text-[#f5f1e8] max-w-[12ch]">
                Hot food that can prove it stayed hot.
              </h1>

              <p className="max-w-[46ch] text-base sm:text-lg text-[#d2cec2] leading-relaxed">
                Turn every dish around in 3D before you order. Then follow it across the city
                with a live temperature reading and a tamper-evident seal, right to your door.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/explore"
                  prefetch={false}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#ff6b2c] px-6 py-3.5 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] transition ember-glow min-h-[48px]"
                >
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  <span>Browse the kitchens</span>
                </Link>

                <LandingHeroActions />
              </div>
            </div>

            <div className="hidden lg:block lg:col-span-5 lg:col-start-8 min-w-0 lg:justify-self-end w-full max-w-md">
              <LandingHeroController telemetrySummary={telemetrySummary} />
            </div>
          </div>
        </div>

        {/* Desktop full-bleed backdrop + mobile framed stage. The frame mirrors
            object-fit: cover so steam and probe stay pinned to the bowl at any size. */}
        <div
          id="hero-3d-slot"
          className="hero-poster relative mx-4 mb-8 h-[230px] sm:h-[280px] rounded-2xl border border-white/12 overflow-hidden bg-[#080a10] lg:mx-0 lg:mb-0 lg:h-auto lg:rounded-none lg:border-0 lg:absolute lg:inset-0 lg:z-0"
        >
          <div className="hero-poster-frame">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/posters/hero-stage.webp"
              srcSet="/posters/hero-stage-640.webp 640w, /posters/hero-stage-960.webp 960w, /posters/hero-stage.webp 1280w"
              sizes="(min-width: 1024px) 100vw, 420px"
              alt="A bowl of tonkotsu ramen above a night-time grid of city blocks and delivery routes"
              width={1280}
              height={720}
              // With CSS inlined nothing render-blocking competes, and on mobile this
              // poster is the LCP element, so fetch it first.
              fetchPriority="high"
              decoding="async"
              className="h-full w-full pointer-events-none select-none"
            />
            <div className="hero-steam" aria-hidden="true">
              <span /><span /><span /><span /><span />
            </div>
            {storyDish && (
              <div className="hero-probe" aria-hidden="true">
                <span className="hero-probe-needle" />
                <span className="hero-probe-reading">
                  <span className="hero-probe-value" style={{ ["--probe-target" as string]: Math.round(storyDish.targetTempC) }} />
                  <span className="hero-probe-unit">°C at the pass</span>
                </span>
              </div>
            )}
          </div>
          {storyDish && (
            <p className="sr-only">
              {storyDish.name} leaves the kitchen at {storyDish.targetTempC}°C.
            </p>
          )}
        </div>
      </section>

      {/* KITCHEN-TO-DOORSTEP SCROLL STORY: Sunset Scroll + Pour Scroll + Liquid Glass */}
      <KitchenToDoorstepStory
        hubColors={restaurants.map((r) => r.accentColor)}
        kitchens={telemetrySummary.activeKitchens}
        activeDeliveries={telemetrySummary.activeDeliveries}
        evidenceNodes={telemetrySummary.verifiedEvidenceNodes}
        heroDish={
          storyDish
            ? {
                name: storyDish.name,
                modelType: storyDish.model3dType,
                targetTempC: storyDish.targetTempC,
              }
            : null
        }
      />

      {/* INTERACTIVE 3D DISH STUDIO */}
      {featuredDishes.length > 0 && (
        <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#ff6b2c]">
                Interactive 3D Culinary Specimens
              </span>
              <h2 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-[#f5f1e8]">
                Rotate, Explode &amp; Inspect Every Layer Before Ordering
              </h2>
            </div>
            <Link
              href="/explore"
              prefetch={false}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#22d3a6] hover:underline min-h-[36px]"
            >
              <span>View all 20 3D dishes</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <LandingDishSpotlight featuredDishes={featuredDishes.slice(0, 3)} />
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
                step: "01 • SEAL",
                title: "3D Kitchen & Thermal Vault",
                desc: "Chef station prep and NFC smart tamper clasp sealing at target core °C.",
                color: "#ff6b2c",
                href: "/auth",
                cta: "Launch Demo Sandbox →",
              },
              {
                step: "02 • VECTOR",
                title: "3D Urban Vector Route",
                desc: "Courier pods across a 3D city grid with Follow, Orbital, and Drop-Zone cameras.",
                color: "#3b82f6",
                href: "/auth",
                cta: "Launch Demo Sandbox →",
              },
              {
                step: "03 • MATRIX",
                title: "3D Thermal & Tilt Graph",
                desc: "Telemetry matrix plotting thermal stability, gyroscopic tilt, and speed.",
                color: "#22d3a6",
                href: "/ml-gates",
                cta: "Inspect ML Gates →",
              },
              {
                step: "04 • LIDAR",
                title: "3D LiDAR Drop-Zone PoD",
                desc: "Calibrated 3D parcel scan, doorstep coordinates, and verified 6-digit OTP.",
                color: "#f5b942",
                href: "/auth",
                cta: "Launch Demo Sandbox →",
              },
            ].map((card) => (
              <div
                key={card.step}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#12151e] p-5"
              >
                <div className="space-y-2">
                  <div className="font-mono-tech text-[11px] font-bold text-[#b0aca0]">
                    EVIDENCE {card.step}
                  </div>
                  <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
                    {card.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#b7b3a8]">{card.desc}</p>
                </div>

                <Link
                  href={card.href}
                  prefetch={false}
                  className="mt-4 inline-flex items-center font-mono-tech text-xs font-semibold hover:underline min-h-[32px]"
                  style={{ color: card.color }}
                >
                  {card.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* AI CHATBOT + HUMAN CHATBOT INTERFACE BAND */}
      <section className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#ff6b2c]/30 bg-[#141319] p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[#ff6b2c]">
                CORSO AI Culinary &amp; Dispatch Concierge
              </div>
              <h3 className="font-display text-2xl font-semibold text-[#f5f1e8]">
                Context-Aware AI Assistant with Live Order &amp; Menu Tools
              </h3>
              <p className="text-sm text-[#b7b3a8] leading-relaxed">
                Ask about live thermal readings, delivery OTPs, macro-filtered 3D dishes, allergen safety, or promos with direct 3D inspection cards.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <LandingConciergeLaunchButton channel="ai" />
              <Link
                href="/support"
                prefetch={false}
                className="inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-medium text-[#f5f1e8] hover:bg-white/10 min-h-[44px]"
              >
                Open Full Support Hub
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-[#22d3a6]/30 bg-[#101719] p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[#22d3a6]">
                Live Human Support &amp; Agent Console
              </div>
              <h3 className="font-display text-2xl font-semibold text-[#f5f1e8]">
                1-Click AI Escalation to Real-Time Human Specialists
              </h3>
              <p className="text-sm text-[#b7b3a8] leading-relaxed">
                Seamless handoff preserves AI transcripts with 3D thermal telemetry; specialists reply live via SSE with internal notes and macros.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <LandingConciergeLaunchButton channel="human" />
              <Link
                href="/agent-console"
                prefetch={false}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 px-4 py-2.5 text-xs font-medium text-[#22d3a6] hover:bg-[#22d3a6]/20 min-h-[44px]"
              >
                <span>Open Human Agent Console →</span>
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
              prefetch={false}
              className="text-sm font-medium text-[#ff6b2c] hover:underline inline-flex items-center gap-1 min-h-[36px]"
            >
              <span>Browse all dishes</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {restaurants.slice(0, 3).map((r) => (
              <Link
                key={r.id}
                href={`/restaurants/${r.slug}`}
                prefetch={false}
                className="group rounded-2xl border border-white/10 bg-[#12151e] p-5 hover:border-white/25 transition flex flex-col justify-between space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px]">
                    <span className="uppercase tracking-wider text-[#22d3a6]">{r.district}</span>
                    <span className="text-[#f5b942]">★ {r.rating.toFixed(2)} ({r.reviewCount})</span>
                  </div>
                  <h3 className="font-display text-xl font-semibold text-[#f5f1e8] group-hover:text-[#ff6b2c] transition">
                    {r.name}
                  </h3>
                  <p className="text-xs text-[#b7b3a8] leading-relaxed">
                    {r.cuisine} — {r.tagline}
                  </p>
                </div>

                <div className="pt-2 border-t border-white/10 font-mono-tech text-[11px] text-[#22d3a6]">
                  {r.etaMin}-{r.etaMax} min • {r.thermalBadge}
                </div>
              </Link>
            ))}
          </div>
          {restaurants.length > 3 ? (
            <div className="mt-5 text-center">
              <Link
                href="/explore"
                prefetch={false}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-medium text-[#f5f1e8] hover:bg-white/10 min-h-[44px]"
              >
                <span>View all {restaurants.length} partner kitchens →</span>
              </Link>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
