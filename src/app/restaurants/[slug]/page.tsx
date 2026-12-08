import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRestaurantBySlug, listMenuItems } from "@/lib/queries";
import { RestaurantDetailClient } from "@/components/marketplace/RestaurantDetailClient";
import { buildMetadata, restaurantJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const restaurant = getRestaurantBySlug(slug);
  if (!restaurant) {
    return buildMetadata({ title: "Kitchen Not Found", noindex: true });
  }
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
  const restaurant = getRestaurantBySlug(slug);
  if (!restaurant) {
    notFound();
  }
  const menuItems = listMenuItems({ restaurantId: restaurant.id });
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(restaurantJsonLd(restaurant)),
        }}
      />
      <RestaurantDetailClient restaurant={restaurant} menuItems={menuItems} />
    </>
  );
}
