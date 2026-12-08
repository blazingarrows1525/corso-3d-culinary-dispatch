import { listMenuItems, listRestaurants } from "@/lib/queries";
import { ExploreClient } from "@/components/marketplace/ExploreClient";

export const dynamic = "force-dynamic";

export default function ExplorePage() {
  const restaurants = listRestaurants();
  const menuItems = listMenuItems();
  return <ExploreClient restaurants={restaurants} menuItems={menuItems} />;
}
