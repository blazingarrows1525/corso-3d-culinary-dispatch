import type { MetadataRoute } from "next";
import { listRestaurants } from "@/lib/queries";
import { canonicalUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticRoutes: Array<{ path: string; priority: number; freq: "daily" | "weekly" }> = [
    { path: "/", priority: 1.0, freq: "daily" },
    { path: "/explore", priority: 0.9, freq: "daily" },
    { path: "/ml-gates", priority: 0.85, freq: "daily" },
    { path: "/security", priority: 0.7, freq: "weekly" },
    { path: "/support", priority: 0.7, freq: "weekly" },
    { path: "/ops", priority: 0.6, freq: "weekly" },
    { path: "/credits", priority: 0.3, freq: "weekly" },
  ];

  let restaurantEntries: MetadataRoute.Sitemap = [];
  try {
    restaurantEntries = (await listRestaurants()).map((r) => ({
      url: canonicalUrl(`/restaurants/${r.slug}`),
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.8,
    }));
  } catch {
    restaurantEntries = [];
  }

  return [
    ...staticRoutes.map((route) => ({
      url: canonicalUrl(route.path),
      lastModified: now,
      changeFrequency: route.freq,
      priority: route.priority,
    })),
    ...restaurantEntries,
  ];
}
