import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getRestaurantBySlug, listMenuItems } from "@/lib/queries";
import { getCachedSsr } from "@/lib/ssr-cache";
import { DishCard } from "@/components/marketplace/DishCard";
import { kitchenPhoto, money } from "@/lib/photos";
import { buildMetadata, restaurantJsonLd, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

async function loadRestaurantBundle(slug: string) {
  return getCachedSsr(`page:restaurant:${slug}:v2`, 60_000, async () => {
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
    return buildMetadata({ title: "Kitchen not found", noindex: true });
  }
  const { restaurant } = bundle;
  return buildMetadata({
    title: `${restaurant.name}, ${restaurant.district}`,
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
  const photo = kitchenPhoto(restaurant.slug);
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

      <section className="on-dark relative isolate overflow-hidden bg-night text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.src}
          srcSet={photo.srcSet}
          sizes="100vw"
          alt={photo.alt}
          width={1200}
          height={800}
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgb(13_18_20/0.94),rgb(13_18_20/0.5)_55%,rgb(13_18_20/0.25))]" />
        <div className="wrap grid min-h-[min(74vh,720px)] content-end gap-5 pb-10 pt-32">
          <h1 className="title-xl max-w-[12ch]">{restaurant.name}</h1>
          <p className="lead !text-white/90">{restaurant.description}</p>
          <dl className="flex flex-wrap gap-x-10 gap-y-3 pt-2 tabular-nums">
            {[
              ["Delivery", `${restaurant.etaMin} to ${restaurant.etaMax} min`],
              ["Fee", money(restaurant.deliveryFeeCents)],
              ["Minimum", money(restaurant.minOrderCents)],
              ["Rated", `${restaurant.rating} from ${restaurant.reviewCount} sample reviews`],
              ["Where", restaurant.district],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-white/80">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="wrap py-14 lg:py-20" aria-labelledby="menu-title">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <h2 id="menu-title" className="title-lg">
            {menuItems.length} dishes
          </h2>
          <Link href="/explore" prefetch={false} className="link min-h-11 content-center font-semibold">
            All kitchens
          </Link>
        </div>
        <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {menuItems.map((d) => (
            <DishCard key={d.id} dish={d} showKitchen={false} sizes="(min-width: 1024px) 23vw, (min-width: 640px) 45vw, 92vw" />
          ))}
        </div>
      </section>
    </>
  );
}
