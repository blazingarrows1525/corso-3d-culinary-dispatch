import * as THREE from "three";
import type { Dish3DConfig, Model3DType } from "@/lib/types";

export interface BuiltDishModel {
  group: THREE.Group;
  layers: THREE.Object3D[];
  steam: {
    points: THREE.Points;
    update: (dt: number, intensity: number) => void;
  } | null;
}

function tagLayer(obj: THREE.Object3D, layerIndex: number, baseY: number): void {
  obj.userData.layerIndex = layerIndex;
  obj.userData.baseY = baseY;
  obj.position.y = baseY;
}

function createSteamParticles(
  intensity: number,
  colorHex = "#f5f1e8",
  radius = 0.65,
  yOrigin = 0.55
) {
  const count = 42;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.random() * radius;
    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = yOrigin + Math.random() * 1.4;
    positions[i * 3 + 2] = Math.sin(angle) * r;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: new THREE.Color(colorHex),
    size: 0.09,
    transparent: true,
    opacity: Math.max(0.05, Math.min(0.55, intensity * 0.45)),
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  let elapsed = 0;

  return {
    points,
    update(dt: number, liveIntensity: number) {
      elapsed += dt;
      mat.opacity = liveIntensity <= 0.05 ? 0 : Math.min(0.55, liveIntensity * 0.45);
      const posAttr = geo.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < count; i += 1) {
        let y = posAttr.getY(i) + dt * (0.45 + liveIntensity * 0.55);
        const phase = phases[i];
        const swayX = Math.sin(elapsed * 1.6 + phase) * 0.004;
        const swayZ = Math.cos(elapsed * 1.3 + phase) * 0.004;
        if (y > yOrigin + 1.65) {
          y = yOrigin + Math.random() * 0.15;
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * radius;
          posAttr.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
        } else {
          posAttr.setXYZ(i, posAttr.getX(i) + swayX, y, posAttr.getZ(i) + swayZ);
        }
      }
      posAttr.needsUpdate = true;
    },
  };
}

export function buildProceduralDish(
  type: Model3DType,
  config?: Partial<Dish3DConfig>
): BuiltDishModel {
  const primary = new THREE.Color(config?.primaryColor || "#ff6b2c");
  const secondary = new THREE.Color(config?.secondaryColor || "#f3d899");
  const accent = new THREE.Color(config?.accentColor || "#f5b942");
  const garnish = new THREE.Color(config?.garnishColor || "#22c55e");
  const steamIntensity = config?.steamIntensity ?? 0.65;

  const group = new THREE.Group();
  const layers: THREE.Object3D[] = [];

  if (type === "ramen") {
    // Layer 0: Ceramic Bowl (Lathe)
    const bowlPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.55, 0.02),
      new THREE.Vector2(0.75, 0.18),
      new THREE.Vector2(1.06, 0.62),
      new THREE.Vector2(1.16, 0.88),
      new THREE.Vector2(1.09, 0.9),
      new THREE.Vector2(0.95, 0.6),
      new THREE.Vector2(0.58, 0.16),
      new THREE.Vector2(0, 0.12),
    ];
    const bowl = new THREE.Mesh(
      new THREE.LatheGeometry(bowlPts, 40),
      new THREE.MeshStandardMaterial({ color: 0x171920, roughness: 0.35, metalness: 0.25 })
    );
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    tagLayer(bowl, 0, -0.35);
    layers.push(bowl);
    group.add(bowl);

    // Layer 1: Rich Tonkotsu Broth
    const broth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.99, 0.92, 0.12, 36),
      new THREE.MeshPhysicalMaterial({
        color: primary,
        roughness: 0.15,
        metalness: 0.05,
        clearcoat: 0.85,
      })
    );
    tagLayer(broth, 1, 0.18);
    layers.push(broth);
    group.add(broth);

    // Layer 2: Alkaline Noodle Swirl
    const noodleGroup = new THREE.Group();
    const noodleMat = new THREE.MeshStandardMaterial({
      color: secondary,
      roughness: 0.5,
    });
    for (let i = 0; i < 4; i += 1) {
      const torus = new THREE.Mesh(
        new THREE.TorusGeometry(0.32 + i * 0.11, 0.042, 10, 32),
        noodleMat
      );
      torus.rotation.x = Math.PI / 2 + (i % 2 === 0 ? 0.08 : -0.06);
      torus.position.y = (i % 2) * 0.03;
      noodleGroup.add(torus);
    }
    tagLayer(noodleGroup, 2, 0.27);
    layers.push(noodleGroup);
    group.add(noodleGroup);

    // Layer 3: Chashu + Ajitama Egg
    const proteinGroup = new THREE.Group();
    const chashuMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.55 });
    const fatRimMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.45 });
    for (let i = 0; i < 2; i += 1) {
      const slice = new THREE.Group();
      const meat = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.07, 24), chashuMat);
      const sear = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.02, 8, 24), fatRimMat);
      sear.rotation.x = Math.PI / 2;
      slice.add(meat, sear);
      slice.position.set(-0.32 + i * 0.28, 0.02 + i * 0.03, -0.18 + i * 0.1);
      slice.rotation.z = 0.24 - i * 0.12;
      proteinGroup.add(slice);
    }
    // Egg halves
    const eggWhite = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0xfaf5e8, roughness: 0.3 })
    );
    eggWhite.scale.set(1.2, 0.55, 0.9);
    eggWhite.position.set(0.36, 0.02, 0.22);
    const yolk = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 18, 16),
      new THREE.MeshPhysicalMaterial({ color: accent, roughness: 0.2, clearcoat: 0.7 })
    );
    yolk.scale.set(1, 0.65, 1);
    yolk.position.set(0.36, 0.08, 0.22);
    proteinGroup.add(eggWhite, yolk);
    tagLayer(proteinGroup, 3, 0.38);
    layers.push(proteinGroup);
    group.add(proteinGroup);

    // Layer 4: Nori, Scallions & Chopsticks
    const crownGroup = new THREE.Group();
    const noriMat = new THREE.MeshStandardMaterial({
      color: 0x0f1f14,
      roughness: 0.7,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 2; i += 1) {
      const nori = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.02), noriMat);
      nori.position.set(0.58 - i * 0.22, 0.12, -0.58 - i * 0.08);
      nori.rotation.set(-0.35, -0.25 + i * 0.2, 0.1);
      crownGroup.add(nori);
    }
    const scallionMat = new THREE.MeshStandardMaterial({ color: garnish, roughness: 0.4 });
    for (let i = 0; i < 10; i += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 8, 16), scallionMat);
      ring.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.3;
      ring.position.set((Math.random() - 0.5) * 0.65, 0.02, (Math.random() - 0.5) * 0.65);
      crownGroup.add(ring);
    }
    const stickMat = new THREE.MeshStandardMaterial({ color: 0xd6b072, roughness: 0.45 });
    for (let i = 0; i < 2; i += 1) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 2.2, 12), stickMat);
      stick.rotation.z = Math.PI / 2 - 0.06;
      stick.rotation.y = 0.2 + i * 0.05;
      stick.position.set(0.05, 0.35, 0.72 + i * 0.12);
      crownGroup.add(stick);
    }
    tagLayer(crownGroup, 4, 0.46);
    layers.push(crownGroup);
    group.add(crownGroup);

    const steam = createSteamParticles(steamIntensity, "#fff2e0", 0.58, 0.52);
    group.add(steam.points);
    return { group, layers, steam };
  }

  if (type === "pizza") {
    // Layer 0: Sourdough Crust & Base
    const crustGroup = new THREE.Group();
    const doughMat = new THREE.MeshStandardMaterial({ color: 0xdba966, roughness: 0.75 });
    const charMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.85 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.08, 42), doughMat);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.13, 14, 42), doughMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.04;
    crustGroup.add(base, rim);
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      const blister = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), charMat);
      blister.scale.set(1.2, 0.5, 1.2);
      blister.position.set(Math.cos(a) * 1.13, 0.14, Math.sin(a) * 1.13);
      crustGroup.add(blister);
    }
    tagLayer(crustGroup, 0, -0.15);
    layers.push(crustGroup);
    group.add(crustGroup);

    // Layer 1: Tomato Sauce
    const sauce = new THREE.Mesh(
      new THREE.CylinderGeometry(1.04, 1.04, 0.03, 36),
      new THREE.MeshPhysicalMaterial({ color: primary, roughness: 0.35, clearcoat: 0.4 })
    );
    tagLayer(sauce, 1, -0.06);
    layers.push(sauce);
    group.add(sauce);

    // Layer 2: Mozzarella Islands
    const cheeseGroup = new THREE.Group();
    const cheeseMat = new THREE.MeshPhysicalMaterial({
      color: secondary,
      roughness: 0.3,
      clearcoat: 0.5,
    });
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      const r = i === 0 ? 0.08 : 0.42 + (i % 2) * 0.28;
      const island = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.035, 18), cheeseMat);
      island.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      cheeseGroup.add(island);
    }
    tagLayer(cheeseGroup, 2, 0.0);
    layers.push(cheeseGroup);
    group.add(cheeseGroup);

    // Layer 3: Soppressata / Mushrooms & Basil Crown
    const topGroup = new THREE.Group();
    const pepMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.48 });
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const r = i % 3 === 0 ? 0.32 : 0.72;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.04, 18), pepMat);
      cup.position.set(Math.cos(a) * r, 0.02, Math.sin(a) * r);
      topGroup.add(cup);
    }
    const basilMat = new THREE.MeshStandardMaterial({
      color: garnish,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), basilMat);
      leaf.scale.set(1.3, 0.12, 0.85);
      leaf.position.set(Math.cos(a) * 0.48, 0.06, Math.sin(a) * 0.48);
      leaf.rotation.y = a;
      topGroup.add(leaf);
    }
    tagLayer(topGroup, 3, 0.08);
    layers.push(topGroup);
    group.add(topGroup);

    const steam = createSteamParticles(steamIntensity, "#ffebd6", 0.75, 0.2);
    group.add(steam.points);
    return { group, layers, steam };
  }

  if (type === "burger") {
    const bunMat = new THREE.MeshStandardMaterial({ color: primary, roughness: 0.55 });
    const pattyMat = new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.85 });
    const cheeseMat = new THREE.MeshPhysicalMaterial({
      color: accent,
      roughness: 0.25,
      clearcoat: 0.6,
    });

    // Layer 0: Bottom Brioche Heel
    const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.8, 0.26, 32), bunMat);
    tagLayer(heel, 0, -0.45);
    layers.push(heel);
    group.add(heel);

    // Layer 1: Crisp Lettuce & Pickles
    const greens = new THREE.Group();
    const letMat = new THREE.MeshStandardMaterial({ color: garnish, roughness: 0.5 });
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const frill = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), letMat);
      frill.scale.set(1.2, 0.14, 0.9);
      frill.position.set(Math.cos(a) * 0.58, 0, Math.sin(a) * 0.58);
      greens.add(frill);
    }
    tagLayer(greens, 1, -0.24);
    layers.push(greens);
    group.add(greens);

    // Layer 2: Double Wagyu Smash Patties
    const patties = new THREE.Group();
    for (let p = 0; p < 2; p += 1) {
      const patty = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.91, 0.16, 28), pattyMat);
      patty.position.y = p * 0.22;
      patties.add(patty);
    }
    tagLayer(patties, 2, -0.05);
    layers.push(patties);
    group.add(patties);

    // Layer 3: Melted Aged Comté Cheese
    const cheese = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 1.38), cheeseMat);
    cheese.rotation.y = Math.PI / 5;
    tagLayer(cheese, 3, 0.28);
    layers.push(cheese);
    group.add(cheese);

    // Layer 4: Sesame Brioche Crown
    const crownGroup = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.86, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52),
      bunMat
    );
    dome.scale.set(1, 0.68, 1);
    crownGroup.add(dome);
    const seedMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.4 });
    for (let i = 0; i < 20; i += 1) {
      const phi = 0.2 + (i % 5) * 0.18;
      const theta = i * 1.4;
      const seed = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), seedMat);
      seed.scale.set(1.5, 0.6, 0.9);
      seed.position.set(
        Math.sin(phi) * Math.cos(theta) * 0.85,
        Math.cos(phi) * 0.58,
        Math.sin(phi) * Math.sin(theta) * 0.85
      );
      crownGroup.add(seed);
    }
    tagLayer(crownGroup, 4, 0.4);
    layers.push(crownGroup);
    group.add(crownGroup);

    const steam = createSteamParticles(steamIntensity, "#ffeedb", 0.5, 0.55);
    group.add(steam.points);
    return { group, layers, steam };
  }

  if (type === "sushi") {
    // Layer 0: Hinoki Cedar Geta Tray
    const trayGroup = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xcaa472, roughness: 0.65 });
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 1.25), woodMat);
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.1), woodMat);
    leg1.position.set(-0.75, -0.14, 0);
    const leg2 = leg1.clone();
    leg2.position.x = 0.75;
    trayGroup.add(board, leg1, leg2);
    tagLayer(trayGroup, 0, -0.25);
    layers.push(trayGroup);
    group.add(trayGroup);

    // Layer 1: Shari Rice Beds
    const shariGroup = new THREE.Group();
    const riceMat = new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.6 });
    const xOffsets = [-0.62, -0.2, 0.22, 0.64];
    for (const x of xOffsets) {
      const rice = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.52), riceMat);
      rice.position.set(x, 0, -0.05);
      shariGroup.add(rice);
    }
    tagLayer(shariGroup, 1, -0.08);
    layers.push(shariGroup);
    group.add(shariGroup);

    // Layer 2: Otoro, Salmon & Uni Netta Cuts
    const fishGroup = new THREE.Group();
    const colors = [primary, new THREE.Color("#fb7185"), accent, new THREE.Color("#f43f5e")];
    xOffsets.forEach((x, idx) => {
      const cut = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.09, 0.64),
        new THREE.MeshPhysicalMaterial({
          color: colors[idx],
          roughness: 0.25,
          clearcoat: 0.7,
        })
      );
      cut.position.set(x, 0, -0.04);
      fishGroup.add(cut);
    });
    tagLayer(fishGroup, 2, 0.08);
    layers.push(fishGroup);
    group.add(fishGroup);

    // Layer 3: Wasabi, Ikura & Chopsticks
    const garnishGroup = new THREE.Group();
    const wasabi = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.16, 10),
      new THREE.MeshStandardMaterial({ color: garnish, roughness: 0.7 })
    );
    wasabi.position.set(-0.78, 0.06, 0.42);
    garnishGroup.add(wasabi);
    const ikuraMat = new THREE.MeshPhysicalMaterial({
      color: 0xff6b2c,
      roughness: 0.1,
      clearcoat: 1.0,
    });
    for (let i = 0; i < 6; i += 1) {
      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), ikuraMat);
      pearl.position.set(0.22 + (i % 3) * 0.06 - 0.06, 0.08, -0.05 + Math.floor(i / 3) * 0.07);
      garnishGroup.add(pearl);
    }
    tagLayer(garnishGroup, 3, 0.18);
    layers.push(garnishGroup);
    group.add(garnishGroup);

    return { group, layers, steam: null };
  }

  if (type === "beverage") {
    // Layer 0: Thermal Tumbler Vessel
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.48, 1.55, 32, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.36,
        roughness: 0.1,
        metalness: 0.1,
        clearcoat: 1.0,
        side: THREE.DoubleSide,
      })
    );
    const cupBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.48, 0.08, 32),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.25 })
    );
    cupBase.position.y = -0.78;
    const cupGrp = new THREE.Group();
    cupGrp.add(cup, cupBase);
    tagLayer(cupGrp, 0, 0.0);
    layers.push(cupGrp);
    group.add(cupGrp);

    // Layer 1: Liquid Core & Ice Cubes
    const liquidGrp = new THREE.Group();
    const liquid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.44, 1.25, 28),
      new THREE.MeshPhysicalMaterial({
        color: primary,
        roughness: 0.12,
        clearcoat: 0.9,
        transparent: true,
        opacity: 0.88,
      })
    );
    liquidGrp.add(liquid);
    const iceMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.75,
      roughness: 0.08,
    });
    for (let i = 0; i < 4; i += 1) {
      const ice = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), iceMat);
      ice.position.set(Math.cos(i * 1.5) * 0.16, 0.45 + (i % 2) * 0.12, Math.sin(i * 1.5) * 0.16);
      ice.rotation.set(i * 0.5, i * 0.8, 0.3);
      liquidGrp.add(ice);
    }
    tagLayer(liquidGrp, 1, -0.05);
    layers.push(liquidGrp);
    group.add(liquidGrp);

    // Layer 2: Citrus Garnish & Metal Straw
    const topGrp = new THREE.Group();
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.05, 20),
      new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4 })
    );
    wheel.rotation.z = Math.PI / 2.4;
    wheel.position.set(0.48, 0.1, 0);
    const straw = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 2.0, 12),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.2 })
    );
    straw.rotation.z = -0.18;
    straw.position.set(-0.18, 0.25, 0.08);
    topGrp.add(wheel, straw);
    tagLayer(topGrp, 2, 0.65);
    layers.push(topGrp);
    group.add(topGrp);

    return { group, layers, steam: null };
  }

  if (type === "dessert") {
    // Layer 0: Chilled Slate Disc
    const slate = new THREE.Mesh(
      new THREE.CylinderGeometry(1.08, 1.12, 0.1, 36),
      new THREE.MeshStandardMaterial({ color: 0x16181f, roughness: 0.55, metalness: 0.2 })
    );
    tagLayer(slate, 0, -0.35);
    layers.push(slate);
    group.add(slate);

    // Layer 1: Tart Base / Sponge
    const baseCake = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.82, 0.28, 32),
      new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.65 })
    );
    tagLayer(baseCake, 1, -0.14);
    layers.push(baseCake);
    group.add(baseCake);

    // Layer 2: Silky Mousse / Glaze Dome
    const mousse = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.78, 0.36, 32),
      new THREE.MeshPhysicalMaterial({ color: primary, roughness: 0.25, clearcoat: 0.6 })
    );
    tagLayer(mousse, 2, 0.16);
    layers.push(mousse);
    group.add(mousse);

    // Layer 3: Gold Leaf / Pistachio Garnish Crown
    const crown = new THREE.Group();
    const goldLeaf = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.14, 0),
      new THREE.MeshStandardMaterial({ color: accent, metalness: 0.92, roughness: 0.15 })
    );
    goldLeaf.scale.set(1.2, 0.5, 1.2);
    crown.add(goldLeaf);
    const nutMat = new THREE.MeshStandardMaterial({ color: garnish, roughness: 0.5 });
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const nut = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), nutMat);
      nut.position.set(Math.cos(a) * 0.44, -0.06, Math.sin(a) * 0.44);
      crown.add(nut);
    }
    tagLayer(crown, 3, 0.45);
    layers.push(crown);
    group.add(crown);

    const steam =
      steamIntensity > 0.2
        ? createSteamParticles(steamIntensity, "#fde68a", 0.45, 0.4)
        : null;
    if (steam) group.add(steam.points);
    return { group, layers, steam };
  }

  // Default / 'bowl': Harvest / Chirashi Bowl
  const bowlPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.65, 0.02),
    new THREE.Vector2(1.05, 0.35),
    new THREE.Vector2(1.18, 0.62),
    new THREE.Vector2(1.11, 0.64),
    new THREE.Vector2(0.95, 0.34),
    new THREE.Vector2(0, 0.1),
  ];
  const vessel = new THREE.Mesh(
    new THREE.LatheGeometry(bowlPts, 36),
    new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.4, metalness: 0.2 })
  );
  tagLayer(vessel, 0, -0.32);
  layers.push(vessel);
  group.add(vessel);

  const grainBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.85, 0.18, 32),
    new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.7 })
  );
  tagLayer(grainBase, 1, 0.0);
  layers.push(grainBase);
  group.add(grainBase);

  const medley = new THREE.Group();
  const sliceMat = new THREE.MeshPhysicalMaterial({
    color: primary,
    roughness: 0.3,
    clearcoat: 0.45,
  });
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const piece = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.46), sliceMat);
    piece.position.set(Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48);
    piece.rotation.y = -a;
    medley.add(piece);
  }
  tagLayer(medley, 2, 0.16);
  layers.push(medley);
  group.add(medley);

  const micro = new THREE.Group();
  const herbMat = new THREE.MeshStandardMaterial({ color: garnish, roughness: 0.45 });
  const seedMat = new THREE.MeshPhysicalMaterial({ color: accent, clearcoat: 0.9, roughness: 0.15 });
  for (let i = 0; i < 10; i += 1) {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 10),
      i % 2 === 0 ? herbMat : seedMat
    );
    dot.position.set((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9);
    micro.add(dot);
  }
  tagLayer(micro, 3, 0.28);
  layers.push(micro);
  group.add(micro);

  const steam =
    steamIntensity > 0.2
      ? createSteamParticles(steamIntensity, "#e6fff7", 0.55, 0.36)
      : null;
  if (steam) group.add(steam.points);
  return { group, layers, steam };
}
