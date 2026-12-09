import crypto from "node:crypto";
import type { DbClient } from "./db";
import { computeEvidenceHash, hashPassword } from "./security";

function seedPassword(envKey: string): string {
  const val = process.env[envKey]?.trim();
  if (val && val.length >= 8) return val;
  return crypto.randomBytes(32).toString("hex");
}

export async function seedDatabase(db: DbClient): Promise<void> {
  const existing = await db.get<{ cnt: number | string }>("SELECT COUNT(*) as cnt FROM restaurants");
  if (existing && Number(existing.cnt) > 0) {
    return;
  }

  const now = new Date();
  const iso = (minutesAgo: number) =>
    new Date(now.getTime() - minutesAgo * 60_000).toISOString();

  await db.transaction(async (tx) => {
    const prep = (sql: string) => ({
      run: (...args: unknown[]) => tx.run(sql, ...args),
    });
    // 1. Users across all RBAC roles
    const insertUser = prep(`
      INSERT INTO users (
        id, email, name, phone, role, password_hash, avatar_color,
        default_address, default_lat, default_lng, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);

    const users = [
      {
        id: "usr-customer-1",
        email: "customer@corso.delivery",
        name: "Maya Lin",
        phone: "+1 (212) 555-0148",
        role: "customer",
        password: seedPassword("CORSO_DEMO_CUSTOMER_PASSWORD"),
        color: "#ff6b2c",
        address: "420 Mercer Terrace, Apt 8B, SoHo",
        lat: 40.7252,
        lng: -73.9978,
      },
      {
        id: "usr-merchant-1",
        email: "merchant@corso.delivery",
        name: "Chef Kenji Sato",
        phone: "+1 (212) 555-0192",
        role: "merchant",
        password: seedPassword("CORSO_MERCHANT_PASSWORD"),
        color: "#f5b942",
        address: "18 E 20th St, Flatiron Culinary Lab",
        lat: 40.7391,
        lng: -73.9896,
      },
      {
        id: "usr-courier-1",
        email: "courier@corso.delivery",
        name: "Marco Vance",
        phone: "+1 (212) 555-0174",
        role: "courier",
        password: seedPassword("CORSO_DEMO_COURIER_PASSWORD"),
        color: "#22d3a6",
        address: "Dispatch Hub Alpha, Midtown South",
        lat: 40.7425,
        lng: -73.9882,
      },
      {
        id: "usr-agent-1",
        email: "agent@corso.delivery",
        name: "Elena Rostova",
        phone: "+1 (212) 555-0115",
        role: "support_agent",
        password: seedPassword("CORSO_AGENT_PASSWORD"),
        color: "#3b82f6",
        address: "CORSO Command Desk, Hudson Yards",
        lat: 40.7536,
        lng: -74.0014,
      },
      {
        id: "usr-admin-1",
        email: "admin@corso.delivery",
        name: "Devon Sterling",
        phone: "+1 (212) 555-0101",
        role: "admin",
        password: seedPassword("CORSO_ADMIN_PASSWORD"),
        color: "#a855f7",
        address: "CORSO Core Security Vault",
        lat: 40.7484,
        lng: -73.9857,
      },
    ];

    for (const u of users) {
      await insertUser.run(
        u.id,
        u.email,
        u.name,
        u.phone,
        u.role,
        hashPassword(u.password),
        u.color,
        u.address,
        u.lat,
        u.lng,
        iso(2880)
      );
    }

    // 2. Restaurants
    const insertRest = prep(`
      INSERT INTO restaurants (
        id, slug, name, cuisine, tagline, description, rating, review_count,
        eta_min, eta_max, delivery_fee_cents, min_order_cents,
        kitchen_lat, kitchen_lng, district, accent_color, thermal_badge, is_open, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT DO NOTHING `);

    const restaurants = [
      {
        id: "rest-kurogane",
        slug: "kurogane-ramen-lab",
        name: "Kurogane Ramen Lab",
        cuisine: "Japanese Ramen & Izakaya",
        tagline: "18-hour black garlic tonkotsu sealed at 72°C",
        description:
          "Precision Japanese broth laboratory combining slow-simmered collagen stocks, hand-cut alkaline noodles, and dual-chamber thermal vaults that keep broth piping hot separate from crisp nori.",
        rating: 4.9,
        reviews: 1248,
        etaMin: 18,
        etaMax: 26,
        fee: 299,
        minOrder: 1800,
        lat: 40.7391,
        lng: -73.9896,
        district: "Flatiron District",
        accent: "#ff6b2c",
        badge: "Dual-Chamber 72°C Broth Lock",
      },
      {
        id: "rest-vulcano",
        slug: "forno-vulcano-900",
        name: "Forno Vulcano 900°",
        cuisine: "Wood-Fired Neapolitan",
        tagline: "72-hour fermented sourdough baked in volcanic oak",
        description:
          "Blistered leopard-spotted Neapolitan pies stretched to order, vented through micro-perforated thermal slate boxes so the cornicione arrives audibly crisp.",
        rating: 4.8,
        reviews: 984,
        etaMin: 20,
        etaMax: 30,
        fee: 249,
        minOrder: 2000,
        lat: 40.7239,
        lng: -73.9985,
        district: "SoHo Culinary Row",
        accent: "#f5b942",
        badge: "Active Vent Slate Box",
      },
      {
        id: "rest-kyoto",
        slug: "kyoto-bento-architect",
        name: "Kyoto Bento Architect",
        cuisine: "Omakase Cold-Chain Sushi",
        tagline: "Cryo-stabilized nigiri & truffle sashimi flights",
        description:
          "Line-caught bluefin and Hokkaido uni delivered inside phase-change cold vaults held strictly at 4.0°C ±0.4°C with continuous gyroscopic level monitoring.",
        rating: 4.95,
        reviews: 862,
        etaMin: 22,
        etaMax: 32,
        fee: 399,
        minOrder: 2600,
        lat: 40.7195,
        lng: -74.0089,
        district: "Tribeca Vault",
        accent: "#3b82f6",
        badge: "Cryo-Phase 4°C Cert",
      },
      {
        id: "rest-brioche",
        slug: "brioche-and-ember",
        name: "Brioche & Ember",
        cuisine: "Dry-Aged Wagyu Smash",
        tagline: "45-day dry-aged brisket smash on cultured butter brioche",
        description:
          "Double-seared Wagyu crusted patties, aged Comté melt, and smoked black-pepper tallow fries engineered for zero-condensation transit.",
        rating: 4.85,
        reviews: 1510,
        etaMin: 15,
        etaMax: 24,
        fee: 199,
        minOrder: 1500,
        lat: 40.7421,
        lng: -74.0048,
        district: "Chelsea Marketline",
        accent: "#ef4444",
        badge: "Crisp-Vent Burger Pod",
      },
      {
        id: "rest-verde",
        slug: "verde-botanica",
        name: "Verde Botanica",
        cuisine: "Charred Harvest & Matcha",
        tagline: "Fire-roasted heirloom bowls & ceremonial Kyoto desserts",
        description:
          "Wood-charred miso eggplant, crispy farro, tahini citrus emulsion, and small-batch ceremonial Uji matcha desserts with full macro transparency.",
        rating: 4.88,
        reviews: 730,
        etaMin: 16,
        etaMax: 25,
        fee: 199,
        minOrder: 1600,
        lat: 40.7336,
        lng: -73.9992,
        district: "Greenwich Terrace",
        accent: "#22d3a6",
        badge: "Bio-Thermal Plant Fiber",
      },
    ];

    for (const r of restaurants) {
      await insertRest.run(
        r.id,
        r.slug,
        r.name,
        r.cuisine,
        r.tagline,
        r.description,
        r.rating,
        r.reviews,
        r.etaMin,
        r.etaMax,
        r.fee,
        r.minOrder,
        r.lat,
        r.lng,
        r.district,
        r.accent,
        r.badge,
        iso(2880)
      );
    }

    // 3. Menu Items (20 rich 3D-enabled dishes)
    const insertItem = prep(`
      INSERT INTO menu_items (
        id, restaurant_id, name, slug, category, description, price_cents,
        calories, protein_g, carbs_g, fat_g, prep_minutes, target_temp_c,
        dietary_tags, allergens, model_3d_type, model_3d_config, modifiers_json,
        is_featured, is_available
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT DO NOTHING `);

    const items = [
      // Kurogane Ramen Lab
      {
        id: "item-ramen-black",
        restId: "rest-kurogane",
        name: "Kurogane Black Garlic Tonkotsu",
        slug: "kurogane-black-garlic-tonkotsu",
        category: "Signature Ramen",
        desc: "18-hour charred garlic pork bone broth, torched chashu belly, 63°C jammy ajitama egg, bamboo menma, and springy rye-alkaline noodles.",
        price: 2250,
        cal: 860,
        pro: 42,
        carb: 74,
        fat: 38,
        prep: 11,
        temp: 70.5,
        tags: ["Signature", "High Protein", "Spicy Option"],
        allergens: ["Gluten", "Soy", "Egg", "Sesame"],
        model: "ramen",
        cfg: {
          primaryColor: "#241914",
          secondaryColor: "#e6b86a",
          accentColor: "#ff6b2c",
          garnishColor: "#4ade80",
          steamIntensity: 1.0,
          explodedLayers: [
            "Crisp Roasted Nori & Scallion Crown",
            "Torched Chashu & 63°C Ajitama Egg",
            "Hand-Cut Rye Alkaline Noodles",
            "70.5°C Black Garlic Tonkotsu Emulsion",
            "Matte Obsidian Ceramic Thermal Bowl",
          ],
        },
        mods: [
          { id: "mod-egg", name: "Double Ajitama Soft Egg", priceCents: 250 },
          { id: "mod-chashu", name: "Extra Torched Pork Belly", priceCents: 450 },
          { id: "mod-chili", name: "Smoked Carolina Reaper Rayu", priceCents: 150 },
        ],
        featured: 1,
      },
      {
        id: "item-ramen-yuzu",
        restId: "rest-kurogane",
        name: "Golden Yuzu Shio Tori Paitan",
        slug: "golden-yuzu-shio-tori-paitan",
        category: "Signature Ramen",
        desc: "Silky whipped heritage chicken broth brightened with Kochi yuzu zest, charred scallion oil, and crispy chicken thigh katsu.",
        price: 2100,
        cal: 740,
        pro: 44,
        carb: 68,
        fat: 29,
        prep: 10,
        temp: 69.0,
        tags: ["Dairy-Free", "Chef Favorite"],
        allergens: ["Gluten", "Egg", "Soy"],
        model: "ramen",
        cfg: {
          primaryColor: "#d99b38",
          secondaryColor: "#f3d899",
          accentColor: "#f5b942",
          garnishColor: "#65a30d",
          steamIntensity: 0.9,
          explodedLayers: [
            "Kochi Yuzu Peel & Micro Scallions",
            "Crispy Heritage Chicken & Menma",
            "Alkaline Straight Noodles",
            "69°C Whipped Tori Paitan Broth",
            "Sandstone Artisan Vessel",
          ],
        },
        mods: [
          { id: "mod-bamboo", name: "Extra Charred Menma", priceCents: 200 },
          { id: "mod-yuzu", name: "Yuzu Kosho Paste Side", priceCents: 125 },
        ],
        featured: 0,
      },
      {
        id: "item-kuro-yuzu-soda",
        restId: "rest-kurogane",
        name: "Charcoal Yuzu Craft Fizz",
        slug: "charcoal-yuzu-craft-fizz",
        category: "Chilled Elixirs",
        desc: "Cold-pressed Japanese yuzu juice, activated bamboo charcoal, ginger blossom, and sparkling mineral water chilled to 3.8°C.",
        price: 750,
        cal: 85,
        pro: 0,
        carb: 21,
        fat: 0,
        prep: 3,
        temp: 3.8,
        tags: ["Vegan", "Gluten-Free", "Chilled"],
        allergens: [],
        model: "beverage",
        cfg: {
          primaryColor: "#1f242d",
          secondaryColor: "#f5b942",
          accentColor: "#22d3a6",
          garnishColor: "#fef08a",
          steamIntensity: 0.1,
          explodedLayers: [
            "Candied Yuzu Wheel & Rosemary",
            "Sparkling Bamboo Charcoal Infusion",
            "Crystal Thermal-Insulated Tumbler",
          ],
        },
        mods: [{ id: "mod-less-ice", name: "Light Crystal Ice", priceCents: 0 }],
        featured: 0,
      },
      {
        id: "item-kuro-sesame",
        restId: "rest-kurogane",
        name: "Black Sesame Mille-Crêpe Dome",
        slug: "black-sesame-mille-crepe",
        category: "Patisserie",
        desc: "Twenty paper-thin toasted black sesame crêpes layered with Hokkaido mascarpone cream and salted kinako dust.",
        price: 1150,
        cal: 420,
        pro: 8,
        carb: 44,
        fat: 24,
        prep: 4,
        temp: 5.5,
        tags: ["Vegetarian", "Artisan Dessert"],
        allergens: ["Gluten", "Dairy", "Egg", "Sesame"],
        model: "dessert",
        cfg: {
          primaryColor: "#2a2b32",
          secondaryColor: "#e6dfd1",
          accentColor: "#f5b942",
          garnishColor: "#d97706",
          steamIntensity: 0.0,
          explodedLayers: [
            "24k Gold Leaf & Kinako Dust",
            "Toasted Black Sesame Glaze",
            "20-Layer Crêpe & Mascarpone Stack",
            "Chilled Slate Serving Disc",
          ],
        },
        mods: [{ id: "mod-matcha-drizzle", name: "Warm Uji Matcha Pour", priceCents: 200 }],
        featured: 0,
      },

      // Forno Vulcano 900
      {
        id: "item-pizza-diavola",
        restId: "rest-vulcano",
        name: "Vulcano Diavola & Hot Honey",
        slug: "vulcano-diavola-hot-honey",
        category: "Wood-Fired Pizza",
        desc: "San Marzano DOP tomatoes, fior di latte, crispy Calabrian soppressata cups, charred basil, and wildflower chili honey.",
        price: 2400,
        cal: 920,
        pro: 38,
        carb: 98,
        fat: 41,
        prep: 12,
        temp: 66.5,
        tags: ["Spicy", "Wood-Fired", "Signature"],
        allergens: ["Gluten", "Dairy"],
        model: "pizza",
        cfg: {
          primaryColor: "#d94326",
          secondaryColor: "#f5deb3",
          accentColor: "#ff6b2c",
          garnishColor: "#16a34a",
          steamIntensity: 0.85,
          explodedLayers: [
            "Wildflower Chili Honey & Charred Basil",
            "Crispy Cupped Calabrian Soppressata",
            "Aged Fior di Latte & San Marzano DOP",
            "72-Hour Oak-Blistered Sourdough Crust",
          ],
        },
        mods: [
          { id: "mod-burrata", name: "Whole Pugliese Burrata Crown", priceCents: 550 },
          { id: "mod-garlic-dip", name: "Roasted Black Garlic Aioli", priceCents: 175 },
        ],
        featured: 1,
      },
      {
        id: "item-pizza-tartufo",
        restId: "rest-vulcano",
        name: "Nero Tartufo & Wild Maitake",
        slug: "nero-tartufo-wild-maitake",
        category: "Wood-Fired Pizza",
        desc: "Roasted maitake & oyster mushrooms, shaved Umbrian black truffle cream, aged fontina, thyme, and smoked sea salt.",
        price: 2650,
        cal: 880,
        pro: 32,
        carb: 94,
        fat: 40,
        prep: 13,
        temp: 65.0,
        tags: ["Vegetarian", "Truffle"],
        allergens: ["Gluten", "Dairy"],
        model: "pizza",
        cfg: {
          primaryColor: "#46382d",
          secondaryColor: "#f3e6c8",
          accentColor: "#f5b942",
          garnishColor: "#4d7c0f",
          steamIntensity: 0.8,
          explodedLayers: [
            "Shaved Umbrian Black Truffle",
            "Oak-Roasted Maitake & Thyme",
            "Fontina Val d'Aosta Bianca Base",
            "Blistered Sourdough Foundation",
          ],
        },
        mods: [
          { id: "mod-prosciutto", name: "Add 24-Month Prosciutto di Parma", priceCents: 500 },
        ],
        featured: 0,
      },
      {
        id: "item-pizza-margherita",
        restId: "rest-vulcano",
        name: "Bufala Gold Margherita",
        slug: "bufala-gold-margherita",
        category: "Wood-Fired Pizza",
        desc: "Crushed Vesuvio tomatoes, creamy Campania mozzarella di bufala, cold-pressed Sicilian olive oil, and torn basil leaves.",
        price: 2050,
        cal: 780,
        pro: 30,
        carb: 92,
        fat: 31,
        prep: 10,
        temp: 66.0,
        tags: ["Vegetarian", "Classic"],
        allergens: ["Gluten", "Dairy"],
        model: "pizza",
        cfg: {
          primaryColor: "#dc2626",
          secondaryColor: "#fef3c7",
          accentColor: "#22c55e",
          garnishColor: "#15803d",
          steamIntensity: 0.75,
          explodedLayers: [
            "Sicilian EVOO & Sweet Torn Basil",
            "Campania Mozzarella di Bufala",
            "Crushed Vesuvio Tomato Passata",
            "Fermented Oak-Fired Crust",
          ],
        },
        mods: [{ id: "mod-anchovy", name: "Cantabrian Anchovy Fillets", priceCents: 350 }],
        featured: 0,
      },
      {
        id: "item-vulcano-blood-orange",
        restId: "rest-vulcano",
        name: "Sicilian Blood Orange Aranciata",
        slug: "sicilian-blood-orange-aranciata",
        category: "Chilled Elixirs",
        desc: "Etna volcanic blood orange press, bitter chinotto botanicals, and crushed mint over hand-carved ice.",
        price: 680,
        cal: 95,
        pro: 1,
        carb: 23,
        fat: 0,
        prep: 3,
        temp: 3.5,
        tags: ["Vegan", "Gluten-Free"],
        allergens: [],
        model: "beverage",
        cfg: {
          primaryColor: "#ea580c",
          secondaryColor: "#fb7185",
          accentColor: "#f5b942",
          garnishColor: "#22c55e",
          steamIntensity: 0.05,
          explodedLayers: [
            "Fresh Crushed Mint & Blood Orange Slice",
            "Sparkling Etna Chinotto Press",
            "Thermal Double-Wall Vessel",
          ],
        },
        mods: [],
        featured: 0,
      },

      // Kyoto Bento Architect
      {
        id: "item-sushi-omakase",
        restId: "rest-kyoto",
        name: "Grand Imperial Omakase 12-Piece",
        slug: "grand-imperial-omakase",
        category: "Cold-Chain Nigiri",
        desc: "Bluefin otoro, Hokkaido uni, seared kinmedai, sweet amaebi, and salmon ikura cradled in red-vinegar shari at 4.1°C.",
        price: 3800,
        cal: 620,
        pro: 46,
        carb: 62,
        fat: 18,
        prep: 14,
        temp: 4.1,
        tags: ["Gluten-Free Option", "High Protein", "Cold-Chain"],
        allergens: ["Fish", "Shellfish", "Soy"],
        model: "sushi",
        cfg: {
          primaryColor: "#f97316",
          secondaryColor: "#faf5eb",
          accentColor: "#14b8a6",
          garnishColor: "#22c55e",
          steamIntensity: 0.0,
          explodedLayers: [
            "Fresh Shizuoka Wasabi & Gold Ikura",
            "Otoro, Uni & Kinmedai Netta Cuts",
            "Aged Akazu Red-Vinegar Shari",
            "4.1°C Phase-Change Hinoki Bento",
          ],
        },
        mods: [
          { id: "mod-uni", name: "Extra Hokkaido Uni Piece", priceCents: 900 },
          { id: "mod-tamari", name: "Gluten-Free Organic Tamari", priceCents: 0 },
        ],
        featured: 1,
      },
      {
        id: "item-sushi-truffle",
        restId: "rest-kyoto",
        name: "Torched Wagyu & Truffle Roll",
        slug: "torched-wagyu-truffle-roll",
        category: "Signature Rolls",
        desc: "A5 Miyazaki striploin kissed with binchotan flame, snow crab, avocado, and aged ponzu truffle pearls.",
        price: 2850,
        cal: 690,
        pro: 34,
        carb: 58,
        fat: 35,
        prep: 12,
        temp: 16.0,
        tags: ["Signature", "Chef Craft"],
        allergens: ["Shellfish", "Soy", "Sesame"],
        model: "sushi",
        cfg: {
          primaryColor: "#7c2d12",
          secondaryColor: "#f8fafc",
          accentColor: "#f5b942",
          garnishColor: "#4ade80",
          steamIntensity: 0.2,
          explodedLayers: [
            "Truffle Ponzu Pearls & Scallion",
            "Binchotan-Torched A5 Wagyu Ribbon",
            "Snow Crab & Creamy Avocado Core",
            "Toasted Ariake Nori & Shari",
          ],
        },
        mods: [{ id: "mod-caviar", name: "Oscietra Caviar Bump (5g)", priceCents: 1400 }],
        featured: 0,
      },
      {
        id: "item-kyoto-chirashi",
        restId: "rest-kyoto",
        name: "Abyssal Bluefin Chirashi Bowl",
        slug: "abyssal-bluefin-chirashi-bowl",
        category: "Bento Bowls",
        desc: "Sashimi mosaic of akami, chutoro, Hokkaido scallop, tamagoyaki, pickled lotus, and toasted sesame over seasoned rice.",
        price: 3100,
        cal: 640,
        pro: 48,
        carb: 66,
        fat: 19,
        prep: 11,
        temp: 4.5,
        tags: ["High Protein", "Cold-Chain"],
        allergens: ["Fish", "Shellfish", "Egg", "Soy", "Sesame"],
        model: "bowl",
        cfg: {
          primaryColor: "#ef4444",
          secondaryColor: "#fef3c7",
          accentColor: "#3b82f6",
          garnishColor: "#10b981",
          steamIntensity: 0.0,
          explodedLayers: [
            "Ikura Pearls & Micro Shiso Leaf",
            "Bluefin Trio & Hokkaido Scallop",
            "Aged Akazu Sushi Rice Bed",
            "4.5°C Lacquered Thermal Box",
          ],
        },
        mods: [{ id: "mod-ginger", name: "House Pickled Young Ginger", priceCents: 100 }],
        featured: 0,
      },
      {
        id: "item-kyoto-matcha-tiramisu",
        restId: "rest-kyoto",
        name: "Uji Matcha Mascarpone Box",
        slug: "uji-matcha-mascarpone-box",
        category: "Patisserie",
        desc: "Ceremonial stone-milled Uji matcha dusted over whipped mascarpone cloud and espresso-soaked sponge.",
        price: 1200,
        cal: 390,
        pro: 7,
        carb: 36,
        fat: 24,
        prep: 4,
        temp: 4.0,
        tags: ["Vegetarian", "Cold-Chain"],
        allergens: ["Gluten", "Dairy", "Egg"],
        model: "dessert",
        cfg: {
          primaryColor: "#15803d",
          secondaryColor: "#fefce8",
          accentColor: "#22d3a6",
          garnishColor: "#4ade80",
          steamIntensity: 0.0,
          explodedLayers: [
            "Ceremonial Uji Matcha Velvet Dust",
            "Whipped Hokkaido Mascarpone Cloud",
            "Roasted Hojicha Sponge Base",
            "Cryo-Insulated Hinoki Cube",
          ],
        },
        mods: [],
        featured: 0,
      },

      // Brioche & Ember
      {
        id: "item-burger-wagyu",
        restId: "rest-brioche",
        name: "Ember Double Wagyu Smash",
        slug: "ember-double-wagyu-smash",
        category: "Smash Burgers",
        desc: "Two lacy-edged dry-aged Wagyu patties, melted 18-month Comté, caramelized bourbon onions, house dill pickles, and bone-marrow aioli.",
        price: 1950,
        cal: 940,
        pro: 52,
        carb: 54,
        fat: 56,
        prep: 9,
        temp: 64.5,
        tags: ["High Protein", "Signature", "Halal"],
        allergens: ["Gluten", "Dairy", "Egg"],
        model: "burger",
        cfg: {
          primaryColor: "#c26e2d",
          secondaryColor: "#5c2c16",
          accentColor: "#f5b942",
          garnishColor: "#22c55e",
          steamIntensity: 0.75,
          explodedLayers: [
            "Toasted Cultured Butter Brioche Crown",
            "18-Month Comté & Bourbon Onions",
            "Double Lacy-Edge Dry-Aged Wagyu",
            "Crisp Butter Lettuce & Dill Pickles",
            "Marrow Aioli & Grilled Brioche Heel",
          ],
        },
        mods: [
          { id: "mod-patty", name: "Add 3rd Wagyu Smash Patty", priceCents: 600 },
          { id: "mod-truffle-fries", name: "Side Tallow Rosemary Fries", priceCents: 650 },
        ],
        featured: 1,
      },
      {
        id: "item-burger-hot-chicken",
        restId: "rest-brioche",
        name: "Sichuan Peppercorn Crispy Brioche",
        slug: "sichuan-crispy-brioche",
        category: "Sandwiches",
        desc: "Buttermilk-brined free-range thigh glazed in tingling Sichuan chili oil, pickled daikon slaw, and cooling yuzu ranch.",
        price: 1750,
        cal: 820,
        pro: 41,
        carb: 64,
        fat: 43,
        prep: 10,
        temp: 63.0,
        tags: ["Spicy", "Halal"],
        allergens: ["Gluten", "Dairy", "Egg", "Sesame"],
        model: "burger",
        cfg: {
          primaryColor: "#b91c1c",
          secondaryColor: "#d97706",
          accentColor: "#ff6b2c",
          garnishColor: "#86efac",
          steamIntensity: 0.65,
          explodedLayers: [
            "Sesame Brioche Top & Yuzu Ranch",
            "Crisp Pickled Daikon & Cabbage Slaw",
            "Sichuan Chili-Glazed Crispy Thigh",
            "Ventilated Crisp-Lock Base Bun",
          ],
        },
        mods: [{ id: "mod-extra-heat", name: "Ghost Pepper Crunch Dust", priceCents: 100 }],
        featured: 0,
      },
      {
        id: "item-brioche-shake",
        restId: "rest-brioche",
        name: "Salted Burnt-Caramel Nitro Shake",
        slug: "salted-burnt-caramel-shake",
        category: "Chilled Elixirs",
        desc: "Grass-fed Jersey custard spun with amber burnt-caramel, Maldon sea salt flakes, and dark cacao nibs.",
        price: 950,
        cal: 540,
        pro: 12,
        carb: 62,
        fat: 27,
        prep: 4,
        temp: 2.5,
        tags: ["Vegetarian", "Chilled"],
        allergens: ["Dairy"],
        model: "beverage",
        cfg: {
          primaryColor: "#92400e",
          secondaryColor: "#fef3c7",
          accentColor: "#f5b942",
          garnishColor: "#451a03",
          steamIntensity: 0.0,
          explodedLayers: [
            "Whipped Jersey Cream & Cacao Nibs",
            "Burnt-Caramel Jersey Custard Core",
            "Sub-Zero Insulated Shake Pod",
          ],
        },
        mods: [{ id: "mod-espresso", name: "Double Ristretto Shot", priceCents: 225 }],
        featured: 0,
      },
      {
        id: "item-brioche-cookie",
        restId: "rest-brioche",
        name: "Molten Valrhona Skillet Cookie",
        slug: "molten-valrhona-skillet-cookie",
        category: "Patisserie",
        desc: "70% Valrhona Guanaja dark chocolate puddle baked in brown-butter dough, finished with flaky sea salt.",
        price: 1050,
        cal: 490,
        pro: 7,
        carb: 58,
        fat: 26,
        prep: 7,
        temp: 54.0,
        tags: ["Vegetarian", "Warm Dessert"],
        allergens: ["Gluten", "Dairy", "Egg"],
        model: "dessert",
        cfg: {
          primaryColor: "#451a03",
          secondaryColor: "#b45309",
          accentColor: "#ff6b2c",
          garnishColor: "#fde68a",
          steamIntensity: 0.45,
          explodedLayers: [
            "Maldon Sea Salt Flakes",
            "70% Valrhona Molten Chocolate Core",
            "Caramelized Brown-Butter Cookie Rim",
          ],
        },
        mods: [{ id: "mod-vanilla-pint", name: "Madagascar Vanilla Bean Scoop", priceCents: 350 }],
        featured: 0,
      },

      // Verde Botanica
      {
        id: "item-verde-miso",
        restId: "rest-verde",
        name: "Charred Miso Eggplant & Farro Bowl",
        slug: "charred-miso-eggplant-farro",
        category: "Harvest Bowls",
        desc: "Binchotan-charred Japanese eggplant, crispy ancient farro, whipped tahini-lemon emulsion, pomegranate, and toasted pistachios.",
        price: 1850,
        cal: 610,
        pro: 22,
        carb: 71,
        fat: 26,
        prep: 9,
        temp: 56.0,
        tags: ["Vegan", "High Fiber", "Signature"],
        allergens: ["Gluten", "Sesame", "Tree Nuts"],
        model: "bowl",
        cfg: {
          primaryColor: "#15803d",
          secondaryColor: "#581c87",
          accentColor: "#22d3a6",
          garnishColor: "#e11d48",
          steamIntensity: 0.55,
          explodedLayers: [
            "Pomegranate Jewels & Crushed Pistachio",
            "Charred White-Miso Nasu Eggplant",
            "Crispy Heritage Farro & Baby Kale",
            "Whipped Lemon-Tahini Foundation",
          ],
        },
        mods: [
          { id: "mod-halloumi", name: "Add Seared Cypriot Halloumi", priceCents: 450 },
          { id: "mod-avocado", name: "Half Hass Avocado Fan", priceCents: 300 },
        ],
        featured: 1,
      },
      {
        id: "item-verde-protein",
        restId: "rest-verde",
        name: "Mediterranean Herb Salmon & Quinoa",
        slug: "mediterranean-herb-salmon-quinoa",
        category: "Harvest Bowls",
        desc: "Slow-roasted Faroe Island salmon, tricolor quinoa, blistered heirloom tomatoes, Kalamata olives, and salsa verde.",
        price: 2350,
        cal: 680,
        pro: 46,
        carb: 48,
        fat: 32,
        prep: 10,
        temp: 58.0,
        tags: ["Gluten-Free", "High Protein", "Dairy-Free"],
        allergens: ["Fish"],
        model: "bowl",
        cfg: {
          primaryColor: "#fb7185",
          secondaryColor: "#22c55e",
          accentColor: "#f5b942",
          garnishColor: "#ef4444",
          steamIntensity: 0.5,
          explodedLayers: [
            "Herb Salsa Verde & Micro Arugula",
            "Crisp-Skin Faroe Salmon Fillet",
            "Blistered Heirloom Tomatoes & Olives",
            "Warm Tricolor Quinoa Base",
          ],
        },
        mods: [{ id: "mod-extra-salmon", name: "Double Salmon Portion", priceCents: 850 }],
        featured: 0,
      },
      {
        id: "item-verde-tonic",
        restId: "rest-verde",
        name: "Emerald Spirulina & Cucumber Tonic",
        slug: "emerald-spirulina-tonic",
        category: "Chilled Elixirs",
        desc: "Cold-pressed English cucumber, crisp green apple, blue-green spirulina, lime, and mint held at 3.5°C.",
        price: 820,
        cal: 110,
        pro: 3,
        carb: 24,
        fat: 0,
        prep: 3,
        temp: 3.5,
        tags: ["Vegan", "Gluten-Free", "Raw"],
        allergens: [],
        model: "beverage",
        cfg: {
          primaryColor: "#10b981",
          secondaryColor: "#a7f3d0",
          accentColor: "#22d3a6",
          garnishColor: "#34d399",
          steamIntensity: 0.0,
          explodedLayers: [
            "Fresh Mint Sprig & Lime Zest",
            "Cold-Pressed Spirulina Elixir",
            "Bio-Insulated Glass Carafe",
          ],
        },
        mods: [{ id: "mod-ginger-boost", name: "Fiery Peruvian Ginger Shot", priceCents: 150 }],
        featured: 0,
      },
      {
        id: "item-verde-pistachio",
        restId: "rest-verde",
        name: "Bronte Pistachio & Rose Gelato Tart",
        slug: "bronte-pistachio-rose-tart",
        category: "Patisserie",
        desc: "Roasted Sicilian Bronte pistachio mousse over dark cacao almond crust with Damascus rosewater glaze.",
        price: 1180,
        cal: 410,
        pro: 9,
        carb: 34,
        fat: 27,
        prep: 4,
        temp: 3.0,
        tags: ["Vegan", "Gluten-Free"],
        allergens: ["Tree Nuts"],
        model: "dessert",
        cfg: {
          primaryColor: "#65a30d",
          secondaryColor: "#3b2314",
          accentColor: "#f43f5e",
          garnishColor: "#bef264",
          steamIntensity: 0.0,
          explodedLayers: [
            "Crushed Bronte Pistachios & Rose Petals",
            "Silky Sicilian Pistachio Mousse",
            "Raw Cacao Almond Tart Shell",
          ],
        },
        mods: [],
        featured: 0,
      },
    ];

    for (const it of items) {
      await insertItem.run(
        it.id,
        it.restId,
        it.name,
        it.slug,
        it.category,
        it.desc,
        it.price,
        it.cal,
        it.pro,
        it.carb,
        it.fat,
        it.prep,
        it.temp,
        JSON.stringify(it.tags),
        JSON.stringify(it.allergens),
        it.model,
        JSON.stringify(it.cfg),
        JSON.stringify(it.mods),
        it.featured
      );
    }

    // 4. Promo codes
    const insertPromo = prep(`
      INSERT INTO promo_codes (code, discount_type, discount_value, min_subtotal_cents, description, active)
      VALUES (?, ?, ?, ?, ?, 1)
     ON CONFLICT DO NOTHING `);
    await insertPromo.run("CORSO3D", "percent", 20, 1500, "20% off spatial culinary orders over $15");
    await insertPromo.run("FRESH15", "flat_cents", 1500, 3500, "$15 off orders $35 or more");
    await insertPromo.run("ZEROFEE", "free_delivery", 0, 1500, "Waived courier delivery fee on orders $15+");

    // 5. Seed Orders with full 3D Evidence Chains & Telemetry
    const insertOrder = prep(`
      INSERT INTO orders (
        id, customer_id, restaurant_id, courier_id, status,
        subtotal_cents, delivery_fee_cents, thermal_vault_fee_cents, tax_cents, tip_cents,
        discount_cents, total_cents, promo_code, payment_method, payment_last4, payment_status,
        delivery_address, delivery_instructions, drop_zone_type, delivery_lat, delivery_lng,
        delivery_otp, otp_verified, seal_code, seal_intact, target_temp_c, current_temp_c,
        progress_pct, estimated_minutes_left, idempotency_key, pod_summary, rating, review_comment,
        created_at, updated_at, delivered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);

    const insertOrderItem = prep(`
      INSERT INTO order_items (id, order_id, menu_item_id, name, model_3d_type, quantity, unit_price_cents, modifiers_json, special_notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);

    const insertEv = prep(`
      INSERT INTO order_evidence_events (
        id, order_id, seq, stage, title, detail, actor_role, actor_name,
        temp_c, tilt_deg, seal_status, evidence_type, metadata_json, prev_hash, event_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);

    const insertTel = prep(`
      INSERT INTO order_telemetry_points (
        id, order_id, seq, progress_pct, lat, lng, altitude_m, speed_kmh,
        temp_c, humidity_pct, tilt_deg, g_force, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);

    // Helper to write chained evidence
    const writeChainedEvents = async (
      orderId: string,
      events: Array<{
        seq: number;
        stage: string;
        title: string;
        detail: string;
        actorRole: string;
        actorName: string;
        tempC: number;
        tiltDeg: number;
        sealStatus: string;
        evidenceType: string;
        metadata: Record<string, unknown>;
        createdAt: string;
      }>
    ) => {
      let prev = "GENESIS_00000000000000000000000000000000";
      for (const ev of events) {
        const hash = computeEvidenceHash({
          orderId,
          seq: ev.seq,
          stage: ev.stage,
          title: ev.title,
          actorRole: ev.actorRole,
          tempC: ev.tempC,
          tiltDeg: ev.tiltDeg,
          sealStatus: ev.sealStatus,
          evidenceType: ev.evidenceType,
          createdAt: ev.createdAt,
          prevHash: prev,
        });
        await insertEv.run(
          `ev-${orderId}-${ev.seq}`,
          orderId,
          ev.seq,
          ev.stage,
          ev.title,
          ev.detail,
          ev.actorRole,
          ev.actorName,
          ev.tempC,
          ev.tiltDeg,
          ev.sealStatus,
          ev.evidenceType,
          JSON.stringify(ev.metadata),
          prev,
          hash,
          ev.createdAt
        );
        prev = hash;
      }
    };

    // Order 1: IN_TRANSIT live flagship order
    const ord1 = "ORD-2026-9041";
    await insertOrder.run(
      ord1,
      "usr-customer-1",
      "rest-kurogane",
      "usr-courier-1",
      "IN_TRANSIT",
      3250,
      299,
      150,
      288,
      500,
      650,
      3837,
      "CORSO3D",
      "card_tok",
      "4242",
      "authorized_settled",
      "420 Mercer Terrace, Apt 8B, SoHo",
      "Leave at concierge lobby shelf if I miss buzzer; keep broth upright.",
      "lobby",
      40.7252,
      -73.9978,
      "482913",
      0,
      "SEAL-94F2",
      1,
      70.5,
      68.4,
      68,
      6,
      "seed-idem-9041",
      null,
      null,
      null,
      iso(21),
      iso(1),
      null
    );

    await insertOrderItem.run(
      "oi-9041-1",
      ord1,
      "item-ramen-black",
      "Kurogane Black Garlic Tonkotsu",
      "ramen",
      1,
      2500,
      JSON.stringify([{ id: "mod-egg", name: "Double Ajitama Soft Egg", priceCents: 250 }]),
      "Broth separated in dual chamber"
    );
    await insertOrderItem.run(
      "oi-9041-2",
      ord1,
      "item-kuro-yuzu-soda",
      "Charcoal Yuzu Craft Fizz",
      "beverage",
      1,
      750,
      JSON.stringify([]),
      null
    );

    await writeChainedEvents(ord1, [
      {
        seq: 1,
        stage: "PLACED",
        title: "Encrypted Order Initialized",
        detail: "Payment tokenized (•••• 4242), delivery OTP generated, and thermal twin allocated.",
        actorRole: "customer",
        actorName: "Maya Lin",
        tempC: 22.0,
        tiltDeg: 0.0,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { promo: "CORSO3D", dropZone: "lobby" },
        createdAt: iso(21),
      },
      {
        seq: 2,
        stage: "CONFIRMED",
        title: "Kitchen Station Accepted",
        detail: "Kurogane Ramen Lab assigned Prep Bay #04 and initialized broth heater.",
        actorRole: "merchant",
        actorName: "Chef Kenji Sato",
        tempC: 66.2,
        tiltDeg: 0.2,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { station: "BROTH-BAY-04" },
        createdAt: iso(19),
      },
      {
        seq: 3,
        stage: "PREPARING",
        title: "18-Hour Broth & Chashu Sear",
        detail: "Core broth measured at 71.2°C; alkaline noodles par-boiled for 95s to prevent over-steeping.",
        actorRole: "merchant",
        actorName: "Chef Kenji Sato",
        tempC: 71.2,
        tiltDeg: 0.4,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { coreTempC: 71.2, prepSeconds: 510 },
        createdAt: iso(14),
      },
      {
        seq: 4,
        stage: "QUALITY_SEALED",
        title: "Smart Tamper Seal SEAL-94F2 Locked",
        detail: "Dual-chamber thermal pod locked; cryptographic NFC seal verified intact.",
        actorRole: "merchant",
        actorName: "Chef Kenji Sato",
        tempC: 70.1,
        tiltDeg: 0.8,
        sealStatus: "LOCKED_INTACT",
        evidenceType: "thermal_seal_3d",
        metadata: { sealCode: "SEAL-94F2", chamberPressureKpa: 101.4 },
        createdAt: iso(10),
      },
      {
        seq: 5,
        stage: "PICKED_UP",
        title: "Courier Custody Transfer Verified",
        detail: "Marco Vance scanned SEAL-94F2 into stabilized thermal carrier #CR-118.",
        actorRole: "courier",
        actorName: "Marco Vance",
        tempC: 69.3,
        tiltDeg: 1.9,
        sealStatus: "LOCKED_INTACT",
        evidenceType: "route_3d",
        metadata: { vehicle: "Thermal E-Pod #118", batteryPct: 92 },
        createdAt: iso(8),
      },
      {
        seq: 6,
        stage: "IN_TRANSIT",
        title: "Midtown-SoHo Vector Active (68%)",
        detail: "Moving south on Broadway Corridor; gyro tilt steady under 2.4°; zero shock spikes.",
        actorRole: "courier",
        actorName: "Marco Vance",
        tempC: 68.4,
        tiltDeg: 1.7,
        sealStatus: "LOCKED_INTACT",
        evidenceType: "route_3d",
        metadata: { speedKmh: 28.4, remainingKm: 0.62 },
        createdAt: iso(1),
      },
    ]);

    // 10 live telemetry points from Flatiron (40.7391, -73.9896) toward SoHo (40.7252, -73.9978)
    for (let i = 0; i < 10; i += 1) {
      const frac = (i / 9) * 0.68;
      const lat = 40.7391 + (40.7252 - 40.7391) * frac;
      const lng = -73.9896 + (-73.9978 - -73.9896) * frac;
      await insertTel.run(
        `tel-${ord1}-${i + 1}`,
        ord1,
        i + 1,
        Math.round(frac * 100),
        Number(lat.toFixed(6)),
        Number(lng.toFixed(6)),
        Number((12 + Math.sin(i * 0.6) * 2.5).toFixed(1)),
        Number((18 + Math.sin(i * 0.8) * 11).toFixed(1)),
        Number((70.4 - i * 0.22).toFixed(1)),
        Number((42 + Math.cos(i) * 2).toFixed(1)),
        Number((0.9 + Math.abs(Math.sin(i * 1.1)) * 1.4).toFixed(2)),
        Number((1.01 + Math.abs(Math.cos(i)) * 0.08).toFixed(2)),
        iso(10 - i)
      );
    }

    // Order 2: PREPARING active order
    const ord2 = "ORD-2026-9038";
    await insertOrder.run(
      ord2,
      "usr-customer-1",
      "rest-vulcano",
      null,
      "PREPARING",
      2400,
      249,
      150,
      213,
      400,
      0,
      3412,
      null,
      "wallet_pay",
      "9012",
      "authorized_settled",
      "420 Mercer Terrace, Apt 8B, SoHo",
      "Extra napkins please",
      "porch",
      40.7252,
      -73.9978,
      "731542",
      0,
      "SEAL-55C1",
      1,
      66.5,
      67.8,
      32,
      16,
      "seed-idem-9038",
      null,
      null,
      null,
      iso(9),
      iso(2),
      null
    );
    await insertOrderItem.run(
      "oi-9038-1",
      ord2,
      "item-pizza-diavola",
      "Vulcano Diavola & Hot Honey",
      "pizza",
      1,
      2400,
      JSON.stringify([]),
      "Well-blistered crust"
    );
    await writeChainedEvents(ord2, [
      {
        seq: 1,
        stage: "PLACED",
        title: "Encrypted Order Initialized",
        detail: "Wallet pay verified; sourdough allocation locked.",
        actorRole: "customer",
        actorName: "Maya Lin",
        tempC: 24.0,
        tiltDeg: 0,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { dropZone: "porch" },
        createdAt: iso(9),
      },
      {
        seq: 2,
        stage: "CONFIRMED",
        title: "Oak Deck Oven Queued",
        detail: "Forno Vulcano 900° accepted ticket #V-19.",
        actorRole: "merchant",
        actorName: "Chef Kenji Sato",
        tempC: 45.0,
        tiltDeg: 0.1,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { ovenDeckTempC: 465 },
        createdAt: iso(6),
      },
      {
        seq: 3,
        stage: "PREPARING",
        title: "90-Second Volcanic Oak Bake",
        detail: "Leopard-spotted cornicione emerging from 465°C oak deck.",
        actorRole: "merchant",
        actorName: "Chef Kenji Sato",
        tempC: 67.8,
        tiltDeg: 0.3,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { bakeSeconds: 90 },
        createdAt: iso(2),
      },
    ]);
    await insertTel.run(
      `tel-${ord2}-1`,
      ord2,
      1,
      0,
      40.7239,
      -73.9985,
      11.0,
      0,
      67.8,
      36.0,
      0.3,
      1.0,
      iso(2)
    );

    // Order 3: DELIVERED flagship order with full 3D PoD evidence
    const ord3 = "ORD-2026-8994";
    const podSummary = {
      dropZoneType: "porch",
      parcelDimensionsCm: [32, 24, 14],
      placementOffsetMeters: [0.35, -0.18],
      lidarConfidencePct: 99.4,
      courierNote: "Placed on covered marble doorstep inside dry thermal overhang; OTP 6104 verified.",
      snapshotCode: "POD-3D-8994-VERIFIED",
      capturedAt: iso(135),
    };
    await insertOrder.run(
      ord3,
      "usr-customer-1",
      "rest-kyoto",
      "usr-courier-1",
      "DELIVERED",
      5000,
      399,
      150,
      443,
      800,
      1000,
      5792,
      "CORSO3D",
      "card_tok",
      "4242",
      "authorized_settled",
      "420 Mercer Terrace, Apt 8B, SoHo",
      "Ring bell once and place on doorstep mat.",
      "porch",
      40.7252,
      -73.9978,
      "610489",
      1,
      "SEAL-77A8",
      1,
      4.1,
      4.2,
      100,
      0,
      "seed-idem-8994",
      JSON.stringify(podSummary),
      5,
      "Fish arrived icy crisp at 4.2°C and the 3D drop-zone scan matched my porch mat!",
      iso(170),
      iso(135),
      iso(135)
    );
    await insertOrderItem.run(
      "oi-8994-1",
      ord3,
      "item-sushi-omakase",
      "Grand Imperial Omakase 12-Piece",
      "sushi",
      1,
      3800,
      JSON.stringify([]),
      null
    );
    await insertOrderItem.run(
      "oi-8994-2",
      ord3,
      "item-kyoto-matcha-tiramisu",
      "Uji Matcha Mascarpone Box",
      "dessert",
      1,
      1200,
      JSON.stringify([]),
      null
    );

    await writeChainedEvents(ord3, [
      {
        seq: 1,
        stage: "PLACED",
        title: "Encrypted Cold-Chain Order Created",
        detail: "Cryo-phase vault requested at 4.1°C target.",
        actorRole: "customer",
        actorName: "Maya Lin",
        tempC: 4.5,
        tiltDeg: 0,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { targetTempC: 4.1 },
        createdAt: iso(170),
      },
      {
        seq: 2,
        stage: "PREPARING",
        title: "Omakase Plated & Chilled",
        detail: "Bluefin otoro and uni plated on hinoki tray.",
        actorRole: "merchant",
        actorName: "Chef Kenji Sato",
        tempC: 4.0,
        tiltDeg: 0.2,
        sealStatus: "PENDING_SEAL",
        evidenceType: "prep_3d",
        metadata: { shariTempC: 21.0 },
        createdAt: iso(160),
      },
      {
        seq: 3,
        stage: "QUALITY_SEALED",
        title: "Cryo Seal SEAL-77A8 Engaged",
        detail: "Phase-change cold pack stabilized chamber at 4.1°C.",
        actorRole: "merchant",
        actorName: "Chef Kenji Sato",
        tempC: 4.1,
        tiltDeg: 0.3,
        sealStatus: "LOCKED_INTACT",
        evidenceType: "thermal_seal_3d",
        metadata: { sealCode: "SEAL-77A8" },
        createdAt: iso(154),
      },
      {
        seq: 4,
        stage: "IN_TRANSIT",
        title: "Tribeca to SoHo Cryo Transit",
        detail: "Zero-tilt gimbal stabilized sushi tray throughout transit.",
        actorRole: "courier",
        actorName: "Marco Vance",
        tempC: 4.2,
        tiltDeg: 0.9,
        sealStatus: "LOCKED_INTACT",
        evidenceType: "route_3d",
        metadata: { maxTiltDeg: 1.3 },
        createdAt: iso(144),
      },
      {
        seq: 5,
        stage: "ARRIVING",
        title: "Courier Entered Drop Geofence",
        detail: "Arrived within 12m of 420 Mercer Terrace; OTP challenge ready.",
        actorRole: "courier",
        actorName: "Marco Vance",
        tempC: 4.2,
        tiltDeg: 0.4,
        sealStatus: "LOCKED_INTACT",
        evidenceType: "otp_handshake",
        metadata: { geofenceM: 12 },
        createdAt: iso(137),
      },
      {
        seq: 6,
        stage: "DELIVERED",
        title: "3D LiDAR PoD Captured & OTP Verified",
        detail: "OTP 6104 matched; 3D drop-zone bounding box confirmed upright on porch.",
        actorRole: "courier",
        actorName: "Marco Vance",
        tempC: 4.2,
        tiltDeg: 0.1,
        sealStatus: "VERIFIED_DELIVERED",
        evidenceType: "lidar_pod_3d",
        metadata: podSummary,
        createdAt: iso(135),
      },
    ]);

    for (let i = 0; i < 8; i += 1) {
      const frac = i / 7;
      const lat = 40.7195 + (40.7252 - 40.7195) * frac;
      const lng = -74.0089 + (-73.9978 - -74.0089) * frac;
      await insertTel.run(
        `tel-${ord3}-${i + 1}`,
        ord3,
        i + 1,
        Math.round(frac * 100),
        Number(lat.toFixed(6)),
        Number(lng.toFixed(6)),
        Number((10 + Math.sin(i) * 1.5).toFixed(1)),
        Number((i === 7 ? 0 : 24 + Math.cos(i) * 5).toFixed(1)),
        Number((4.0 + (i % 3) * 0.1).toFixed(1)),
        48.0,
        Number((0.4 + Math.abs(Math.sin(i)) * 0.7).toFixed(2)),
        1.02,
        iso(152 - i * 2)
      );
    }

    // 6. Seed Dual Chat Threads (1 AI Concierge thread + 1 Human Support thread)
    const insertThread = prep(`
      INSERT INTO chat_threads (
        id, customer_id, order_id, channel, status, priority,
        assigned_agent_id, subject, handoff_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);
    const insertMsg = prep(`
      INSERT INTO chat_messages (
        id, thread_id, sender_type, sender_id, sender_name, content,
        attachments_json, is_internal_note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);

    await insertThread.run(
      "thr-ai-welcome",
      "usr-customer-1",
      ord1,
      "ai",
      "active",
      "normal",
      null,
      "CORSO AI Culinary & Dispatch Concierge",
      null,
      iso(25),
      iso(2)
    );
    await insertMsg.run(
      "msg-ai-1",
      "thr-ai-welcome",
      "ai",
      null,
      "CORSO AI Concierge",
      "Welcome back, Maya. Your Kurogane Ramen Lab order (`ORD-2026-9041`) is currently **IN_TRANSIT** at **68.4°C** with smart seal `SEAL-94F2` intact. Ask me about live telemetry, allergen breakdowns, promo codes, 3D dish pairings, or tap **Escalate to Human** anytime.",
      JSON.stringify([
        {
          type: "order_card",
          title: "ORD-2026-9041 • In Transit (6 min ETA)",
          subtitle: "Kurogane Ramen Lab • 68.4°C Thermal Lock",
          data: { orderId: ord1, status: "IN_TRANSIT", tempC: 68.4, progressPct: 68 },
        },
      ]),
      0,
      iso(2)
    );

    await insertThread.run(
      "thr-human-concierge",
      "usr-customer-1",
      ord1,
      "human",
      "assigned_human",
      "high",
      "usr-agent-1",
      "Concierge lobby access note for ORD-2026-9041",
      "AI Escalation Brief: Customer requested concierge lobby shelf coordination with courier Marco Vance for active ramen delivery ORD-2026-9041 (68.4°C, SEAL-94F2 intact).",
      iso(12),
      iso(4)
    );
    await insertMsg.run(
      "msg-hum-1",
      "thr-human-concierge",
      "system",
      null,
      "CORSO Dispatch System",
      "Ticket escalated to Live Human Support Queue with full 3D thermal telemetry & order context attached.",
      JSON.stringify([]),
      0,
      iso(12)
    );
    await insertMsg.run(
      "msg-hum-2",
      "thr-human-concierge",
      "customer",
      "usr-customer-1",
      "Maya Lin",
      "Hi! Our building intercom sometimes delays buzzing—can you let Marco know to call my cell or use the concierge shelf by the marble pillar?",
      JSON.stringify([]),
      0,
      iso(11)
    );
    await insertMsg.run(
      "msg-hum-3",
      "thr-human-concierge",
      "human_agent",
      "usr-agent-1",
      "Elena Rostova (Senior Dispatch)",
      "Hi Maya! Elena here—I just messaged Marco directly and pinned the concierge marble pillar drop-zone note onto his courier HUD. He's 6 minutes away and your broth is holding steady at 68.4°C.",
      JSON.stringify([
        {
          type: "evidence_snapshot",
          title: "Live Thermal Custody Snapshot • SEAL-94F2",
          subtitle: "68.4°C Core • Tilt 1.7° • Hash Verified",
          data: { orderId: ord1, sealCode: "SEAL-94F2", tempC: 68.4 },
        },
      ]),
      0,
      iso(4)
    );
    await insertMsg.run(
      "msg-hum-4",
      "thr-human-concierge",
      "human_agent",
      "usr-agent-1",
      "Elena Rostova (Internal)",
      "Courier Marco confirmed via dispatch radio he sees the concierge instruction.",
      JSON.stringify([]),
      1,
      iso(4)
    );

    // 7. Initial Audit Logs
    const insertAudit = prep(`
      INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, ip_address, status, detail, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING `);
    await insertAudit.run(
      "aud-1",
      "usr-customer-1",
      "ORDER_CHAIN_INITIALIZED",
      "order",
      ord1,
      "127.0.0.1",
      "success",
      "SHA-256 chain-of-custody established for ORD-2026-9041",
      iso(21)
    );
    await insertAudit.run(
      "aud-2",
      "usr-courier-1",
      "SEAL_NFC_VERIFIED",
      "order",
      ord1,
      "127.0.0.1",
      "success",
      "Courier Marco Vance verified smart seal SEAL-94F2",
      iso(8)
    );
    await insertAudit.run(
      "aud-3",
      "usr-courier-1",
      "POD_LIDAR_SIGNED",
      "order",
      ord3,
      "127.0.0.1",
      "success",
      "OTP handshake and 3D drop-zone proof archived for ORD-2026-8994",
      iso(135)
    );
  });
}
