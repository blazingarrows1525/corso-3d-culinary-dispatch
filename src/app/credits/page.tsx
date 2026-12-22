import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Credits",
  description: "Who took the photographs, scanned the ingredients, mapped the city and published the delivery data behind CORSO.",
  path: "/credits",
});

const unsplash = (id: string) => `https://images.unsplash.com/photo-${id}`;
const flickr = (path: string) => `https://www.flickr.com/photos/${path}`;

/** File in /food, what it shows, where it came from. */
const UNSPLASH: Array<[file: string, shows: string, id: string]> = [
  ["item-ramen-black", "Ramen with pork and egg", "1623341214825-9f4f963727da"],
  ["item-ramen-yuzu", "Clear ramen", "1557872943-16a5ac26437e"],
  ["item-burger-wagyu", "Beef burger", "1568901346375-23c9450c58cd"],
  ["item-burger-hot-chicken", "Fried chicken bun", "1606755962773-d324e0a13086"],
  ["item-pizza-diavola", "Pepperoni pizza", "1628840042765-356cda07504e"],
  ["item-pizza-margherita", "Margherita pizza", "1574071318508-1cdbab80d002"],
  ["item-pizza-tartufo", "White pizza", "1590947132387-155cc02f3212"],
  ["item-sushi-omakase", "Sushi plate", "1617196034796-73dfa7b1fd56"],
  ["item-sushi-truffle", "Sushi rolls", "1579871494447-9811cf80d66c"],
  ["item-kyoto-chirashi", "Fish over rice", "1534482421-64566f976cfa"],
  ["item-verde-protein", "Salmon and greens", "1467003909585-2f8a72700288"],
  ["item-kuro-yuzu-soda", "Iced drink", "1556679343-c7306c1976bc"],
  ["item-verde-tonic", "Lime and mint drink", "1513558161293-cdaf765ed2fd"],
  ["item-brioche-shake", "Milkshake", "1541658016709-82535e94bc69"],
  ["item-brioche-cookie", "Chocolate chip cookies", "1499636136210-6f4ee915583e"],
  ["item-kuro-sesame", "Layered cake", "1571115177098-24ec42ed204d"],
  ["k-flame", "Pan over a flame", "1600565193348-f74bd3c7ccdf"],
  ["k-oven", "Pizza oven", "1579751626657-72bc17010498"],
  ["k-chef", "Chef at work", "1577219491135-ce391730fb2c"],
  ["k-hands", "Plating a dish", "1551218808-94e220e084d2"],
  ["k-room", "Dining room", "1517248135467-4c7edcad34c4"],
  ["k-sushi", "Sushi counter", "1580822184713-fc5400e7fe10"],
  ["table", "Shared table", "1466978913421-dad2ebd01d17"],
  ["rider-night", "Rider at night", "1617347454431-f49d7ff5c3b1"],
  ["rider-day", "Rider by day", "1526367790999-0150786686a2"],
  ["nyc-dusk", "Manhattan at dusk", "1518391846015-55a9cc003b25"],
];

const BY_2 = ["CC BY 2.0", "https://creativecommons.org/licenses/by/2.0/"] as const;
const CC0 = ["CC0", "https://creativecommons.org/publicdomain/zero/1.0/"] as const;

const NAMED: Array<{ file: string; title: string; by: string; href: string; licence: readonly [string, string] }> = [
  { file: "item-verde-miso", title: "3 miso eggplant steaks", by: "jules:stonesoup", href: flickr("58367355@N00/6333854396"), licence: BY_2 },
  { file: "item-verde-pistachio", title: "Labneh Tart", by: "simpleprovisions", href: flickr("80665970@N03/11331291104"), licence: BY_2 },
  { file: "item-vulcano-blood-orange", title: "Blood Orange cocktail", by: "sarahstierch", href: flickr("7633518@N08/49295181812"), licence: BY_2 },
  { file: "item-kyoto-matcha-tiramisu", title: "Matcha tiramisu", by: "sarahstierch", href: flickr("7633518@N08/55036923450"), licence: CC0 },
];

const SCANS = [
  ["Avocado", "food_avocado_01"], ["Ginger", "food_ginger_01"], ["Limes", "food_lime_01"],
  ["Pomegranate", "food_pomegranate_01"], ["Buns", "hamburger_buns"], ["Lemon", "lemon"],
  ["Onion", "yellow_onion"], ["Wooden bowl", "wooden_bowl_01"], ["Cutting board", "wooden_cutting_board"],
  ["Café light", "comfy_cafe"],
] as const;

type Source = { what: string; from: string; href: string; licence: string; note?: string };

const CITY: Source[] = [
  { what: "Buildings and their heights", from: "NYC Open Data", href: "https://data.cityofnewyork.us/d/5zhs-2jue", licence: "Open data" },
  { what: "Shoreline", from: "NYC Open Data", href: "https://data.cityofnewyork.us/d/gthc-hcne", licence: "Open data" },
  { what: "Parks", from: "NYC Open Data", href: "https://data.cityofnewyork.us/d/enfh-gkve", licence: "Open data" },
  { what: "Streets", from: "\u00a9 OpenStreetMap contributors", href: "https://www.openstreetmap.org/copyright", licence: "ODbL" },
  { what: "Weather, live", from: "Open-Meteo", href: "https://open-meteo.com/", licence: "CC BY 4.0" },
  { what: "Typeface, Archivo", from: "The Archivo Project Authors", href: "https://github.com/Omnibus-Type/Archivo", licence: "SIL OFL 1.1" },
];

const NUMBERS: Source[] = [
  {
    what: "Ride times and lateness",
    from: "Meituan and INFORMS TSL Research Challenge",
    href: "https://github.com/meituan/Meituan-INFORMS-TSL-Research-Challenge",
    licence: "CC BY-NC 4.0",
    note: "This research was supported by data provided by Meituan. Non-commercial use only.",
  },
  {
    what: "How fast food cools",
    from: "Latter and Heacock, BCIT Environmental Health Journal, 2019",
    href: "https://journals.bcit.ca/index.php/ehj/article/download/24/13/17",
    licence: "Cited",
    note: "Chicken in delivery bags. It also reports the soup measurements by Wang, 2015, that we use.",
  },
];

const SOFTWARE: Source[] = [
  { what: "3D scenes", from: "three.js", href: "https://threejs.org/", licence: "MIT" },
  { what: "Ray tracing", from: "three-gpu-pathtracer", href: "https://github.com/gkjohnson/three-gpu-pathtracer", licence: "MIT" },
  { what: "Depth of each photograph", from: "Depth Anything V2, small", href: "https://github.com/DepthAnything/Depth-Anything-V2", licence: "Apache 2.0" },
  { what: "Outline of each dish", from: "BiRefNet", href: "https://github.com/ZhengPeng7/BiRefNet", licence: "MIT" },
  { what: "Typeface", from: "Archivo by Omnibus-Type", href: "https://fonts.google.com/specimen/Archivo", licence: "SIL OFL 1.1" },
  { what: "Website", from: "Next.js", href: "https://nextjs.org/", licence: "MIT" },
];

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} rel="noopener noreferrer" className="link">
      {children}
    </a>
  );
}

function Shot({ file }: { file: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/food/${file}-${file.startsWith("item-") ? 320 : 640}.webp`}
      alt=""
      width={320}
      height={320}
      loading="lazy"
      decoding="async"
      className="aspect-square w-full rounded-lg object-cover"
    />
  );
}

function Sources({ id, title, lead, rows }: { id: string; title: string; lead: string; rows: Source[] }) {
  return (
    <section aria-labelledby={id} className="grid gap-6 border-t border-line pt-10 lg:grid-cols-[1fr_1.6fr] lg:gap-20">
      <div className="space-y-3">
        <h2 id={id} className="title-md">
          {title}
        </h2>
        <p className="max-w-[40ch] text-ink-2">{lead}</p>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.what} className="grid gap-x-6 gap-y-1 border-b border-line py-4 sm:grid-cols-[1fr_1.4fr_auto]">
            <strong>{r.what}</strong>
            <span>
              <Out href={r.href}>{r.from}</Out>
              {r.note && <span className="mt-1 block text-sm text-ink-2">{r.note}</span>}
            </span>
            <span className="text-ink-2">{r.licence}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function CreditsPage() {
  return (
    <div className="wrap space-y-20 pb-28 pt-10 lg:pt-16">
      <header className="space-y-6">
        <h1 className="title-xl">Credits</h1>
        <p className="lead max-w-[58ch]">
          The food, the kitchens and the city in these pictures are real. The brand, the menu, the prices and the
          reviews are made up.
        </p>
      </header>

      <section aria-labelledby="photos" className="space-y-8">
        <div className="space-y-3">
          <h2 id="photos" className="title-md">
            Photographs
          </h2>
          <p className="max-w-[62ch] text-ink-2">
            All of them are cropped and resized. The heat views over them are worked out from the depth and light in
            each picture. No thermal camera was involved.
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-4">
          {NAMED.map((p) => (
            <li key={p.file} className="space-y-2">
              <Shot file={p.file} />
              <p className="text-sm">
                <Out href={p.href}>{p.title}</Out> by {p.by}, <Out href={p.licence[1]}>{p.licence[0]}</Out>
              </p>
            </li>
          ))}
        </ul>
        <p className="max-w-[62ch] text-ink-2">
          The rest come from Unsplash, under the <Out href="https://unsplash.com/license">Unsplash licence</Out>. Each one
          links to its original.
        </p>
        <ul className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5 lg:grid-cols-7">
          {UNSPLASH.map(([file, shows, id]) => (
            <li key={file} className="space-y-1.5">
              <Shot file={file} />
              <p className="text-sm">
                <Out href={unsplash(id)}>{shows}</Out>
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="scans" className="grid gap-6 border-t border-line pt-10 lg:grid-cols-[1fr_1.6fr] lg:gap-20">
        <div className="space-y-3">
          <h2 id="scans" className="title-md">
            3D scans
          </h2>
          <p className="max-w-[40ch] text-ink-2">
            Photographed from every side and rebuilt in 3D by Poly Haven, who give them away under{" "}
            <Out href={CC0[1]}>CC0</Out>.
          </p>
        </div>
        <ul className="flex flex-wrap content-start gap-x-6 gap-y-3">
          {SCANS.map(([name, id]) => (
            <li key={id}>
              <Out href={`https://polyhaven.com/a/${id}`}>{name}</Out>
            </li>
          ))}
        </ul>
      </section>

      <Sources
        id="city"
        title="The city"
        lead="Lower Manhattan, built from public records. Nothing on the map was drawn by hand."
        rows={CITY}
      />
      <Sources id="numbers" title="The predictions" lead="What the forecasts were learned from." rows={NUMBERS} />
      <Sources id="software" title="Software" lead="The open source work that this stands on." rows={SOFTWARE} />
    </div>
  );
}
