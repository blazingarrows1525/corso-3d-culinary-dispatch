/** Where each photograph lives. Low-resolution originals have no 1400 px version. */
const NO_1400 = [
  "item-brioche-shake",
  "item-kyoto-chirashi",
  "item-kyoto-matcha-tiramisu",
  "item-pizza-tartufo",
  "item-sushi-omakase",
  "item-sushi-truffle",
  "item-verde-miso",
  "item-verde-pistachio",
  "item-vulcano-blood-orange",
];
const FULL = [
  "item-brioche-cookie",
  "item-burger-hot-chicken",
  "item-burger-wagyu",
  "item-kuro-sesame",
  "item-kuro-yuzu-soda",
  "item-pizza-diavola",
  "item-pizza-margherita",
  "item-ramen-black",
  "item-ramen-yuzu",
  "item-verde-protein",
  "item-verde-tonic",
];

export interface Photo {
  src: string;
  srcSet: string;
  large: string;
  map: string;
}

export function dishPhoto(id: string): Photo {
  const key = FULL.includes(id) || NO_1400.includes(id) ? id : "item-ramen-black";
  const sizes = NO_1400.includes(key) ? [320, 640, 960] : [320, 640, 960, 1400];
  const url = (w: number) => `/food/${key}-${w}.webp`;
  return {
    src: url(640),
    srcSet: sizes.map((w) => `${url(w)} ${w}w`).join(", "),
    large: url(sizes[sizes.length - 1]),
    map: `/food/${key}-map.webp`,
  };
}

const KITCHENS: Record<string, { file: string; alt: string }> = {
  "kurogane-ramen-lab": { file: "k-flame", alt: "A cook tossing a flaming pan at the stove" },
  "forno-vulcano-900": { file: "k-oven", alt: "A blistered pizza resting in front of a wood fire" },
  "kyoto-bento-architect": { file: "k-sushi", alt: "Salmon-topped sushi rolls beside chopsticks" },
  "brioche-and-ember": { file: "table", alt: "Friends sharing burgers and fries around a table" },
  "verde-botanica": { file: "k-hands", alt: "Hands slicing green vegetables on a board" },
};

export function kitchenPhoto(slug: string): { src: string; srcSet: string; alt: string } {
  const k = KITCHENS[slug] ?? { file: "k-room", alt: "A quiet dining room before service" };
  return {
    src: `/food/${k.file}-1200.webp`,
    srcSet: `/food/${k.file}-640.webp 640w, /food/${k.file}-1200.webp 1200w, /food/${k.file}-2000.webp 2000w`,
    alt: k.alt,
  };
}

export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
