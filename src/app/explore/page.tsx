import { listMenuItems, listRestaurants } from "@/lib/queries";
import { ExploreClient } from "@/components/marketplace/ExploreClient";

export const dynamic = "force-dynamic";

export default async function ExplorePage() {
  const [restaurants, menuItems] = await Promise.all([
    listRestaurants(),
    listMenuItems(),
  ]);
  return <ExploreClient restaurants={restaurants} menuItems={menuItems} />;
}
