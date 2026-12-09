import { listMenuItems, listRestaurants } from "@/lib/queries";
import { getCachedSsr } from "@/lib/ssr-cache";
import { ExploreClient } from "@/components/marketplace/ExploreClient";

export const dynamic = "force-dynamic";

export default async function ExplorePage() {
  const { restaurants, menuItems } = await getCachedSsr(
    "page:explore:v1",
    30_000,
    async () => {
      const [r, m] = await Promise.all([listRestaurants(), listMenuItems()]);
      return { restaurants: r, menuItems: m };
    }
  );
  return <ExploreClient restaurants={restaurants} menuItems={menuItems} />;
}
