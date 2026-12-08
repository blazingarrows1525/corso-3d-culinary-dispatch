import { getRestaurantBySlug, listMenuItems } from "@/lib/queries";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const restaurant = getRestaurantBySlug(slug);
  if (!restaurant) {
    return Response.json({ error: "Restaurant not found" }, { status: 404 });
  }
  const menuItems = listMenuItems({ restaurantId: restaurant.id });
  return Response.json({ restaurant, menuItems });
}
