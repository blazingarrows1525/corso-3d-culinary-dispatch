import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, MapPin, ShieldCheck, Star, Thermometer } from "lucide-react";
import { getRestaurantBySlug, listMenuItems } from "@/lib/queries";
import { getCachedSsr } from "@/lib/ssr-cache";
import {
  MenuCardActionButtons,
  RestaurantHero3DController,
} from "@/components/marketplace/RestaurantInteractiveIslands";
import { buildMetadata, restaurantJsonLd, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

async function loadRestaurantBundle(slug: string) {
  return getCachedSsr(`page:restaurant:${slug}:v1`, 60_000, async () => {
    const restaurant = await getRestaurantBySlug(slug);
    if (!restaurant) return null;
    const menuItems = await listMenuItems({ restaurantId: restaurant.id });
    return { restaurant, menuItems };
  });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const bundle = await loadRestaurantBundle(slug);
  if (!bundle) {
    return buildMetadata({ title: "Kitchen Not Found", noindex: true });
  }
  const { restaurant } = bundle;
  return buildMetadata({
    title: `${restaurant.name} — 3D Menu & Thermal Dispatch`,
    description: `${restaurant.tagline} ${restaurant.description}`,
    path: `/restaurants/${restaurant.slug}`,
  });
}

export default async function RestaurantPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const bundle = await loadRestaurantBundle(slug);
  if (!bundle) {
    notFound();
  }
  const { restaurant, menuItems } = bundle;
  const heroDish = menuItems.find((m) => m.isFeatured) || menuItems[0];
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <>
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(restaurantJsonLd(restaurant)),
        }}
      />

      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-10">
        <Link
          href="/explore"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b7b3a8] hover:text-white min-h-[36px]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to all 3D Kitchens</span>
        </Link>

        {/* Server-Rendered Storefront Hero */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 rounded-3xl border border-white/12 bg-[#10121a] p-6 sm:p-8 items-center">
          <div className="lg:col-span-6 min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border bg-white/5 px-3 py-1 font-mono-tech text-[10px] uppercase tracking-wider text-[#f5f1e8]"
                style={{ borderColor: `${restaurant.accentColor}66` }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: restaurant.accentColor }}
                />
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
            <RestaurantHero3DController
              heroDish={heroDish}
              posterSlot={
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/posters/${heroDish.model3dType}.webp`}
                    alt={`${heroDish.name} 3D studio render`}
                    width={800}
                    height={600}
                    fetchPriority="high"
                    decoding="sync"
                    className="h-full w-full object-cover"
                  />
                </>
              }
            />
          )}
        </div>

        {/* Full Server-Rendered Menu */}
        <div className="space-y-4">
          <h2 className="font-display text-2xl font-semibold text-[#f5f1e8]">
            Kitchen Menu ({menuItems.length} 3D Dishes)
          </h2>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {menuItems.map((item) => (
              <div
                key={item.id}
                className="min-w-0 rounded-2xl border border-white/10 bg-[#11131a] p-5 flex flex-col justify-between space-y-4 hover:border-white/25 transition"
              >
                <div className="min-w-0 space-y-2.5">
                  <div className="relative h-40 w-full overflow-hidden rounded-xl border border-white/10 bg-[#0b0e16]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/posters/${item.model3dType}.webp`}
                      alt={`${item.name} studio 3D specimen`}
                      width={800}
                      height={600}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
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
                  <MenuCardActionButtons item={item} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
