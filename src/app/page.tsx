import Link from "next/link";
import { preload } from "react-dom";
import { BoxTest } from "@/components/landing/BoxTest";
import { CityJourney } from "@/components/landing/CityJourney";
import { HelpActions } from "@/components/landing/HelpActions";
import { HeroNow, HeroStage } from "@/components/landing/HeroStage";
import { IngredientCounter } from "@/components/counter/IngredientCounter";
import { DishCard } from "@/components/marketplace/DishCard";
import { kitchenPhoto } from "@/lib/photos";
import { listMenuItems, listRestaurants } from "@/lib/queries";
import { getCachedSsr } from "@/lib/ssr-cache";

export const dynamic = "force-dynamic";

// The rail opens with one dish from each kitchen, then the rest of the favourites.
const RAIL = [
  "item-burger-wagyu",
  "item-pizza-margherita",
  "item-ramen-yuzu",
  "item-sushi-omakase",
  "item-verde-miso",
  "item-brioche-cookie",
  "item-burger-hot-chicken",
  "item-kyoto-chirashi",
];

export default async function HomePage() {
  const { restaurants, menuItems } = await getCachedSsr("page:home:v2", 60_000, async () => {
    const [r, m] = await Promise.all([listRestaurants(), listMenuItems()]);
    return { restaurants: r, menuItems: m };
  });

  // The hero photograph is the largest paint: announce it before any script is discovered.
  preload("/food/hero-wide-1200.webp", {
    as: "image",
    fetchPriority: "high",
    media: "(min-width: 1024px)",
    imageSrcSet: "/food/hero-wide-1200.webp 1200w, /food/hero-wide-2000.webp 2000w",
    imageSizes: "75vw",
  });
  preload("/food/hero-tall-640.webp", {
    as: "image",
    fetchPriority: "high",
    media: "(max-width: 1023px)",
    imageSrcSet: "/food/hero-tall-640.webp 640w, /food/hero-tall-760.webp 760w, /food/hero-tall-960.webp 960w",
    imageSizes: "calc(100vw - 2.75rem)",
  });

  const hero = menuItems.find((d) => d.id === "item-ramen-black") ?? menuItems[0];
  const heroKitchen = restaurants.find((r) => r.id === hero?.restaurantId) ?? restaurants[0];
  const rail = RAIL.flatMap((id) => menuItems.find((d) => d.id === id) ?? []);

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1 className="title-xl">Hot food that can prove it stayed hot.</h1>
          <p className="lead">
            Every order rides with a thermometer in the lid. You watch the reading from the kitchen to your door.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/explore" prefetch={false} className="btn btn-ink">
              See the menu
            </Link>
            <a href="#journey" className="btn btn-line">
              Follow a delivery
            </a>
          </div>
          {hero && <HeroNow serveC={hero.targetTempC} />}
        </div>
        {hero && <HeroStage dishName={hero.name} serveC={hero.targetTempC} />}
      </section>

      <section className="py-20 lg:py-28" aria-labelledby="rail-title">
        <div className="wrap mb-8 flex flex-wrap items-end justify-between gap-4">
          <h2 id="rail-title" className="title-lg">
            Tonight&rsquo;s orders
          </h2>
          <Link href="/explore" prefetch={false} className="link min-h-11 content-center text-lg font-semibold">
            All {menuItems.length} dishes
          </Link>
        </div>
        <ul className="rail" aria-label="Popular dishes" tabIndex={0}>
          {rail.map((d) => (
            <li key={d.id}>
              <DishCard dish={d} sizes="(min-width: 1024px) 26vw, (min-width: 640px) 42vw, 78vw" />
            </li>
          ))}
        </ul>
      </section>

      {hero && heroKitchen && (
        <CityJourney
          dishName={hero.name}
          dishPhotoUrl={`/food/${hero.id}-320.webp`}
          kitchen={{ name: heroKitchen.name, lat: heroKitchen.kitchenLat, lng: heroKitchen.kitchenLng }}
          serveC={hero.targetTempC}
        />
      )}

      <BoxTest />

      <section aria-labelledby="counter-title">
        <div className="wrap grid gap-6 pb-10 lg:grid-cols-[1.3fr_1fr] lg:items-end">
          <h2 id="counter-title" className="title-lg">
            What is on the counter
          </h2>
          <p className="lead">
            These are 3D scans of real produce, lit the way a kitchen is. Turn the counter, then pick something to see
            where it ends up.
          </p>
        </div>
        <IngredientCounter dishes={menuItems} />
      </section>

      <section className="wrap py-20 lg:py-32" aria-labelledby="kitchens-title">
        <h2 id="kitchens-title" className="title-lg mb-10">
          The {restaurants.length} kitchens
        </h2>
        <ul className="kitchens">
          {restaurants.map((r) => {
            const p = kitchenPhoto(r.slug);
            return (
              <li key={r.id}>
                <Link href={`/restaurants/${r.slug}`} prefetch={false} className="group block">
                  <span className="block overflow-hidden rounded-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.src}
                      srcSet={p.srcSet}
                      sizes="(min-width: 1024px) 45vw, 92vw"
                      alt={p.alt}
                      width={1200}
                      height={800}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[3/2] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                    />
                  </span>
                  <span className="mt-4 flex items-baseline justify-between gap-4">
                    <h3 className="title-md">{r.name}</h3>
                    <span className="shrink-0 tabular-nums text-ink-2">
                      {r.etaMin} to {r.etaMax} min
                    </span>
                  </span>
                  <span className="mt-1 block text-ink-2">
                    {r.cuisine}, {r.district}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="help-band on-dark" aria-labelledby="help-title">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/food/rider-night-1200.webp" srcSet="/food/rider-night-640.webp 640w, /food/rider-night-1200.webp 1200w, /food/rider-night-2000.webp 2000w" sizes="100vw" alt="" loading="lazy" decoding="async" width={2000} height={1426} />
        <div className="wrap relative grid content-end gap-6 py-16 lg:min-h-[78vh] lg:py-24">
          <h2 id="help-title" className="title-lg max-w-[14ch] text-white">
            Wondering where dinner is?
          </h2>
          <p className="lead !text-white/85">
            The assistant can read your order&rsquo;s live temperature and position. If it can&rsquo;t sort it out, a
            person takes over the same conversation.
          </p>
          <HelpActions />
        </div>
      </section>
    </>
  );
}
