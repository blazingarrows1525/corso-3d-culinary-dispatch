import Link from "next/link";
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
  const storyDish =
    featuredDishes.find((d) => d.model3dType === "ramen") ??
    featuredDishes.find((d) => d.targetTempC >= 50) ??
    featuredDishes[0];

  return (
    <div className="flex flex-col">
      {/* SERVER-RENDERED POSTER-FIRST 3D HERO STAGE */}
      <section className="relative min-h-[82vh] flex flex-col justify-center overflow-hidden border-b border-white/10 bg-[#080a10]">
        {/* Readability vignette (desktop full-bleed backdrop) */}
        <div className="pointer-events-none hidden lg:block absolute inset-0 z-[1] bg-gradient-to-r from-[#08090c]/88 via-[#08090c]/32 to-transparent" />

        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 pt-10 pb-6 sm:px-6 lg:py-20">
          <div className="grid gap-8 lg:grid-cols-12 items-end">
            <div className="lg:col-span-7 min-w-0 space-y-5 sm:space-y-6">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[#22d3a6]/35 bg-[#0e1417]/95 px-3.5 py-1.5">
                <span className="h-2 w-2 rounded-full bg-[#22d3a6]" />
                <span className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#22d3a6]">
                  Live 3D Dispatch Grid • {telemetrySummary.activeKitchens} Kitchens •{" "}
                  {telemetrySummary.verifiedEvidenceNodes} Crypto Evidence Nodes
                </span>
              </div>

              <h1 className="font-display text-[42px] sm:text-5xl lg:text-6xl font-semibold tracking-tight text-[#f5f1e8] leading-[1.06]">
                Culinary Craft,{" "}
                <span className="text-[#ff6b2c]">
                  Proven in Real-Time 3D.
                </span>
              </h1>

              <p className="max-w-xl text-base sm:text-lg text-[#d2cec2] leading-relaxed">
                Explore sculpted 3D dishes before ordering, track every courier pod
                across a live 3D cityscape, verify SHA-256 thermal &amp; gyroscopic
                evidence, and talk seamlessly to AI or live Human Specialists.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/explore"
                  prefetch={false}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#ff6b2c] px-6 py-3.5 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] transition ember-glow min-h-[48px]"
                >
                  <Compass className="h-4 w-4" />
                  <span>Explore 3D Kitchens</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <LandingHeroActions />
              </div>
            </div>

            <div className="lg:col-span-5 min-w-0 lg:justify-self-end w-full max-w-md">
              <LandingHeroController telemetrySummary={telemetrySummary} />
            </div>
          </div>
        </div>

        {/* Desktop full-bleed backdrop + Mobile crisp framed stage */}
        <div
          id="hero-3d-slot"
          className="relative mx-4 mb-8 h-[210px] sm:h-[260px] rounded-2xl border border-white/12 overflow-hidden bg-[#080a10] lg:mx-0 lg:mb-0 lg:h-auto lg:rounded-none lg:border-0 lg:absolute lg:inset-0 lg:z-0"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/posters/hero-stage.webp"
            alt="CORSO 3D studio tonkotsu specimen above illuminated Manhattan dispatch routes"
            width={1280}
            height={720}
            // Text is the mobile LCP element: let the render-blocking CSS win the bandwidth.
            fetchPriority="auto"
            decoding="async"
            className="h-full w-full object-cover object-right pointer-events-none"
          />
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
