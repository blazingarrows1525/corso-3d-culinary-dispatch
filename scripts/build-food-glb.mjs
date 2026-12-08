import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import * as THREE from "three";

// Node FileReader polyfill for Three.js GLTFExporter binary BLOB -> ArrayBuffer
if (typeof globalThis.FileReader === "undefined") {
  globalThis.FileReader = class NodeFileReader {
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          this.onloadend?.();
          this.onload?.();
        })
        .catch((err) => {
          this.error = err;
          this.onerror?.(err);
        });
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = `data:${blob.type || "application/octet-stream"};base64,${Buffer.from(buf).toString("base64")}`;
          this.onloadend?.();
          this.onload?.();
        })
        .catch((err) => {
          this.error = err;
          this.onerror?.(err);
        });
    }
  };
}

const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");

const MODELS_DIR = path.join(process.cwd(), "public", "models");
const POSTERS_DIR = path.join(process.cwd(), "public", "posters");
fs.mkdirSync(MODELS_DIR, { recursive: true });
fs.mkdirSync(POSTERS_DIR, { recursive: true });

function makeLayer(name, index, baseY) {
  const g = new THREE.Group();
  g.name = name;
  g.userData.layerIndex = index;
  g.userData.baseY = baseY;
  g.position.y = baseY;
  return g;
}

function buildRamenGlbScene() {
  const root = new THREE.Group();
  root.name = "dish_ramen";

  // Layer 0: Matte black ceramic bowl + foot ring
  const l0 = makeLayer("layer_0_ceramic_bowl", 0, -0.35);
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.56, 0.0),
    new THREE.Vector2(0.58, 0.08),
    new THREE.Vector2(0.76, 0.22),
    new THREE.Vector2(1.08, 0.65),
    new THREE.Vector2(1.18, 0.9),
    new THREE.Vector2(1.11, 0.92),
    new THREE.Vector2(0.98, 0.62),
    new THREE.Vector2(0.6, 0.18),
    new THREE.Vector2(0, 0.14),
  ];
  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0x161922,
    roughness: 0.34,
    metalness: 0.25,
  });
  l0.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 44), ceramicMat));
  const rimBand = new THREE.Mesh(
    new THREE.TorusGeometry(1.145, 0.03, 12, 44),
    new THREE.MeshStandardMaterial({ color: 0xc26d38, roughness: 0.35, metalness: 0.4 })
  );
  rimBand.rotation.x = Math.PI / 2;
  rimBand.position.y = 0.91;
  l0.add(rimBand);
  root.add(l0);

  // Layer 1: Glistening tonkotsu black-garlic broth
  const l1 = makeLayer("layer_1_tonkotsu_broth", 1, 0.2);
  const broth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.01, 0.94, 0.11, 40),
    new THREE.MeshPhysicalMaterial({
      color: 0xc97324,
      roughness: 0.14,
      metalness: 0.04,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    })
  );
  l1.add(broth);
  root.add(l1);

  // Layer 2: Wavy alkaline noodles peeking across broth surface
  const l2 = makeLayer("layer_2_alkaline_noodles", 2, 0.28);
  const noodleMat = new THREE.MeshStandardMaterial({ color: 0xf4cf76, roughness: 0.45 });
  for (let i = 0; i < 6; i += 1) {
    const wavePts = [];
    for (let s = 0; s <= 24; s += 1) {
      const a = (s / 24) * Math.PI * 1.45 + i * 0.45;
      const rad = 0.22 + (i % 3) * 0.18 + Math.sin(s * 0.9) * 0.045;
      wavePts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(s * 0.7 + i) * 0.025, Math.sin(a) * rad));
    }
    const curve = new THREE.CatmullRomCurve3(wavePts);
    l2.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.032, 8, false), noodleMat));
  }
  root.add(l2);

  // Layer 3: Seared chashu slices & halved ajitama egg
  const l3 = makeLayer("layer_3_chashu_egg", 3, 0.36);
  const porkMat = new THREE.MeshStandardMaterial({ color: 0x7a3410, roughness: 0.52 });
  const rimFatMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.4 });
  for (let i = 0; i < 2; i += 1) {
    const slice = new THREE.Group();
    slice.add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.075, 24), porkMat));
    const fat = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.024, 10, 24), rimFatMat);
    fat.rotation.x = Math.PI / 2;
    slice.add(fat);
    slice.position.set(-0.34 + i * 0.29, 0.03 + i * 0.03, -0.18 + i * 0.14);
    slice.rotation.z = 0.28 - i * 0.12;
    l3.add(slice);
  }
  const eggWhiteMat = new THREE.MeshStandardMaterial({ color: 0xfbf7ec, roughness: 0.28 });
  const yolkMat = new THREE.MeshPhysicalMaterial({ color: 0xff8c1a, roughness: 0.15, clearcoat: 0.85 });
  for (let e = 0; e < 2; e += 1) {
    const eggGrp = new THREE.Group();
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), eggWhiteMat);
    w.scale.set(1.22, 0.52, 0.9);
    const y = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), yolkMat);
    y.scale.set(1, 0.6, 1);
    y.position.y = 0.055;
    eggGrp.add(w, y);
    eggGrp.position.set(0.36 - e * 0.34, 0.03, 0.25 + e * 0.16);
    eggGrp.rotation.y = e * 0.7;
    l3.add(eggGrp);
  }
  root.add(l3);

  // Layer 4: Nori seaweed blades, scallions & honey-bamboo chopsticks
  const l4 = makeLayer("layer_4_nori_chopsticks", 4, 0.45);
  const noriMat = new THREE.MeshStandardMaterial({ color: 0x102818, roughness: 0.72, side: THREE.DoubleSide });
  for (let i = 0; i < 3; i += 1) {
    const nori = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.02), noriMat);
    nori.position.set(0.55 - i * 0.21, 0.14, -0.58 - i * 0.06);
    nori.rotation.set(-0.34, -0.22 + i * 0.24, 0.08);
    l4.add(nori);
  }
  const scallionMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.38 });
  const scallionCoords = [
    [-0.12, 0.28], [0.08, -0.15], [-0.26, 0.12], [0.16, 0.04],
    [0.02, 0.18], [-0.08, -0.08], [0.22, -0.22], [-0.18, 0.36],
  ];
  for (const [sx, sz] of scallionCoords) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.016, 8, 16), scallionMat);
    ring.rotation.x = Math.PI / 2 + 0.15;
    ring.position.set(sx, 0.0, sz);
    l4.add(ring);
  }
  const stickMat = new THREE.MeshStandardMaterial({ color: 0xdcb472, roughness: 0.4 });
  for (let i = 0; i < 2; i += 1) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.032, 2.35, 12), stickMat);
    stick.rotation.z = Math.PI / 2 - 0.05;
    stick.rotation.y = 0.22 + i * 0.055;
    stick.position.set(0.05, 0.18, 0.78 + i * 0.13);
    l4.add(stick);
  }
  root.add(l4);

  return root;
}

function buildPizzaGlbScene() {
  const root = new THREE.Group();
  root.name = "dish_pizza";

  // Layer 0: Dark forged pizza peel + golden blistered cornicione crust
  const l0 = makeLayer("layer_0_crust_peel", 0, -0.15);
  const peelMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.65, roughness: 0.35 });
  const peelDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.34, 1.32, 0.04, 48), peelMat);
  peelDisc.position.y = -0.06;
  const peelHandle = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.75), peelMat);
  peelHandle.position.set(0, -0.06, 1.56);
  l0.add(peelDisc, peelHandle);

  const doughMat = new THREE.MeshStandardMaterial({ color: 0xdfa661, roughness: 0.72 });
  const charMat = new THREE.MeshStandardMaterial({ color: 0x3b2012, roughness: 0.85 });
  l0.add(new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.07, 44), doughMat));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.145, 16, 44), doughMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.055;
  l0.add(rim);
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2;
    const blister = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), charMat);
    blister.scale.set(1.25, 0.55, 1.25);
    blister.position.set(Math.cos(a) * 1.14, 0.175, Math.sin(a) * 1.14);
    l0.add(blister);
  }
  root.add(l0);

  // Layer 1: Rich deep San Marzano tomato sauce
  const l1 = makeLayer("layer_1_tomato_sauce", 1, -0.05);
  l1.add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(1.03, 1.03, 0.032, 40),
      new THREE.MeshPhysicalMaterial({ color: 0xa61b1b, roughness: 0.25, clearcoat: 0.6 })
    )
  );
  root.add(l1);

  // Layer 2: Melted fior di latte buffalo mozzarella pools
  const l2 = makeLayer("layer_2_mozzarella", 2, 0.01);
  const cheeseMat = new THREE.MeshPhysicalMaterial({ color: 0xfff8e7, roughness: 0.28, clearcoat: 0.55 });
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2;
    const r = i === 0 ? 0.08 : 0.42 + (i % 2) * 0.28;
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.04, 20), cheeseMat);
    pool.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    l2.add(pool);
  }
  root.add(l2);

  // Layer 3: Crispy cupped pepperoni rounds (dark sear rim) + vibrant emerald basil leaves
  const l3 = makeLayer("layer_3_toppings_basil", 3, 0.09);
  const pepMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.36 });
  const pepRimMat = new THREE.MeshStandardMaterial({ color: 0x5c0f0f, roughness: 0.55 });
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * Math.PI * 2 + 0.18;
    const r = i % 3 === 0 ? 0.34 : 0.72;
    const cup = new THREE.Group();
    cup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.145, 0.045, 20), pepMat));
    const rimEdge = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.018, 8, 20), pepRimMat);
    rimEdge.rotation.x = Math.PI / 2;
    rimEdge.position.y = 0.022;
    cup.add(rimEdge);
    cup.position.set(Math.cos(a) * r, 0.02, Math.sin(a) * r);
    l3.add(cup);
  }
  const basilMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.42, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 8), basilMat);
    leaf.scale.set(1.35, 0.12, 0.85);
    leaf.position.set(Math.cos(a) * 0.46, 0.06, Math.sin(a) * 0.46);
    leaf.rotation.y = a;
    l3.add(leaf);
  }
  root.add(l3);

  return root;
}

function buildBurgerGlbScene() {
  const root = new THREE.Group();
  root.name = "dish_burger";

  const bunMat = new THREE.MeshStandardMaterial({ color: 0xd9863b, roughness: 0.52 });
  const pattyMat = new THREE.MeshStandardMaterial({ color: 0x451a08, roughness: 0.78 });
  const cheeseMat = new THREE.MeshPhysicalMaterial({ color: 0xfbbf24, roughness: 0.24, clearcoat: 0.65 });

  // Layer 0: Matte porcelain plate + bottom toasted brioche heel
  const l0 = makeLayer("layer_0_brioche_heel", 0, -0.45);
  const plate = new THREE.Mesh(
    new THREE.CylinderGeometry(1.18, 1.08, 0.06, 40),
    new THREE.MeshStandardMaterial({ color: 0x1e222d, roughness: 0.35, metalness: 0.2 })
  );
  plate.position.y = -0.15;
  l0.add(plate);
  l0.add(new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.8, 0.26, 36), bunMat));
  root.add(l0);

  // Layer 1: Rippled butter lettuce + ripe heirloom tomato slices
  const l1 = makeLayer("layer_1_greens_tomato", 1, -0.22);
  const letMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.46 });
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2;
    const frill = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), letMat);
    frill.scale.set(1.25, 0.15, 0.92);
    frill.position.set(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6);
    l1.add(frill);
  }
  const tomato = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.76, 0.06, 28),
    new THREE.MeshPhysicalMaterial({ color: 0xef4444, roughness: 0.2, clearcoat: 0.7 })
  );
  tomato.position.y = 0.05;
  l1.add(tomato);
  root.add(l1);

  // Layer 2: Double seared Wagyu smash patties
  const l2 = makeLayer("layer_2_wagyu_patties", 2, -0.02);
  for (let p = 0; p < 2; p += 1) {
    const patty = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.93, 0.17, 32), pattyMat);
    patty.position.y = p * 0.22;
    l2.add(patty);
  }
  root.add(l2);

  // Layer 3: Melted aged Comte cheddar square
  const l3 = makeLayer("layer_3_melted_cheese", 3, 0.3);
  const cheese = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.055, 1.42), cheeseMat);
  cheese.rotation.y = Math.PI / 5;
  l3.add(cheese);
  root.add(l3);

  // Layer 4: Sesame brioche dome crown
  const l4 = makeLayer("layer_4_sesame_crown", 4, 0.42);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.88, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.52),
    bunMat
  );
  dome.scale.set(1, 0.68, 1);
  l4.add(dome);
  const seedMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.35 });
  for (let i = 0; i < 24; i += 1) {
    const phi = 0.22 + (i % 5) * 0.17;
    const theta = i * 1.35;
    const seed = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), seedMat);
    seed.scale.set(1.5, 0.6, 0.9);
    seed.position.set(
      Math.sin(phi) * Math.cos(theta) * 0.87,
      Math.cos(phi) * 0.59,
      Math.sin(phi) * Math.sin(theta) * 0.87
    );
    l4.add(seed);
  }
  root.add(l4);

  return root;
}

function buildSushiGlbScene() {
  const root = new THREE.Group();
  root.name = "dish_sushi";

  // Layer 0: Hinoki cedar geta bridge board + stilts
  const l0 = makeLayer("layer_0_hinoki_geta", 0, -0.26);
  const woodMat = new THREE.MeshStandardMaterial({ color: 0xd1a56b, roughness: 0.58 });
  l0.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 1.3), woodMat));
  const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.16), woodMat);
  leg1.position.set(-0.78, -0.15, 0);
  const leg2 = leg1.clone();
  leg2.position.x = 0.78;
  l0.add(leg1, leg2);
  root.add(l0);

  // Layer 1: Pressed shari sushi rice cushions + nori belts
  const l1 = makeLayer("layer_1_shari_rice", 1, -0.08);
  const riceMat = new THREE.MeshStandardMaterial({ color: 0xf8f5ec, roughness: 0.55 });
  const xOffsets = [-0.66, -0.22, 0.22, 0.66];
  for (const x of xOffsets) {
    const rice = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.54), riceMat);
    rice.position.set(x, 0, -0.05);
    l1.add(rice);
  }
  root.add(l1);

  // Layer 2: Otoro, King Salmon, Sea Urchin & Tamago sashimi cuts
  const l2 = makeLayer("layer_2_netta_cuts", 2, 0.09);
  const colors = [0xf43f5e, 0xfb923c, 0xf59e0b, 0xef4444];
  xOffsets.forEach((x, idx) => {
    const cut = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.095, 0.68),
      new THREE.MeshPhysicalMaterial({ color: colors[idx], roughness: 0.2, clearcoat: 0.75 })
    );
    cut.position.set(x, 0, -0.04);
    l2.add(cut);
  });
  root.add(l2);

  // Layer 3: Wasabi cone, pickled ginger petals & ikura pearls
  const l3 = makeLayer("layer_3_wasabi_ikura", 3, 0.19);
  const wasabi = new THREE.Mesh(
    new THREE.ConeGeometry(0.15, 0.18, 12),
    new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.65 })
  );
  wasabi.position.set(-0.82, 0.06, 0.44);
  const gari = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 14, 10),
    new THREE.MeshPhysicalMaterial({ color: 0xfda4af, roughness: 0.35, clearcoat: 0.4 })
  );
  gari.scale.set(1.2, 0.42, 0.9);
  gari.position.set(0.82, 0.0, 0.44);
  l3.add(wasabi, gari);

  const ikuraMat = new THREE.MeshPhysicalMaterial({ color: 0xff6b2c, roughness: 0.08, clearcoat: 1.0 });
  for (let i = 0; i < 6; i += 1) {
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), ikuraMat);
    pearl.position.set(0.22 + (i % 3) * 0.065 - 0.065, 0.08, -0.06 + Math.floor(i / 3) * 0.08);
    l3.add(pearl);
  }
  root.add(l3);

  return root;
}

function buildBowlGlbScene() {
  const root = new THREE.Group();
  root.name = "dish_bowl";

  // Layer 0: Wide stoneware bowl
  const l0 = makeLayer("layer_0_stoneware_bowl", 0, -0.32);
  const bowlPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.66, 0.02),
    new THREE.Vector2(1.06, 0.36),
    new THREE.Vector2(1.2, 0.64),
    new THREE.Vector2(1.12, 0.66),
    new THREE.Vector2(0.95, 0.35),
    new THREE.Vector2(0, 0.11),
  ];
  l0.add(
    new THREE.Mesh(
      new THREE.LatheGeometry(bowlPts, 40),
      new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.38, metalness: 0.18 })
    )
  );
  root.add(l0);

  // Layer 1: Seasoned sushi rice / wild farro grain mound
  const l1 = makeLayer("layer_1_grain_base", 1, 0.03);
  const mound = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.45),
    new THREE.MeshStandardMaterial({ color: 0xe6d6ad, roughness: 0.78 })
  );
  mound.scale.set(1.0, 0.32, 1.0);
  mound.position.y = -0.05;
  l1.add(mound);
  root.add(l1);

  // Layer 2: Sculpted glazed salmon sashimi fillets & fanned curved avocado fan
  const l2 = makeLayer("layer_2_protein_avocado", 2, 0.22);
  const glazedMat = new THREE.MeshPhysicalMaterial({ color: 0xea582b, roughness: 0.25, clearcoat: 0.7 });
  for (let i = 0; i < 4; i += 1) {
    const angle = -0.5 + i * 0.38;
    const fillet = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.36, 8, 16), glazedMat);
    fillet.rotation.set(Math.PI / 2 - 0.25, angle, 0.15);
    fillet.position.set(-0.28 + i * 0.18, 0.02, -0.35 + (i % 2) * 0.08);
    l2.add(fillet);
  }
  const avoMat = new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.42 });
  for (let i = 0; i < 5; i += 1) {
    const arcSlice = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.052, 10, 18, Math.PI * 0.85),
      avoMat
    );
    arcSlice.rotation.x = Math.PI / 2 - 0.3;
    arcSlice.rotation.z = 0.5 + i * 0.18;
    arcSlice.position.set(0.38, 0.03 + i * 0.015, 0.22 - i * 0.06);
    l2.add(arcSlice);
  }
  const edamameMat = new THREE.MeshPhysicalMaterial({ color: 0x22c55e, roughness: 0.3, clearcoat: 0.45 });
  for (let i = 0; i < 7; i += 1) {
    const bean = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), edamameMat);
    bean.scale.set(1.25, 0.85, 0.9);
    bean.position.set(-0.46 + (i % 3) * 0.13, 0.01, 0.28 + Math.floor(i / 3) * 0.12);
    l2.add(bean);
  }
  root.add(l2);

  // Layer 3: Watermelon radish thin medallions & toasted sesame seeds
  const l3 = makeLayer("layer_3_radish_micros", 3, 0.34);
  const radMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.38 });
  const radRimMat = new THREE.MeshStandardMaterial({ color: 0xfef2f2, roughness: 0.4 });
  for (let i = 0; i < 3; i += 1) {
    const coinGrp = new THREE.Group();
    coinGrp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.018, 18), radMat));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.012, 6, 18), radRimMat);
    rim.rotation.x = Math.PI / 2;
    coinGrp.add(rim);
    coinGrp.position.set(-0.08 + i * 0.14, i * 0.025, 0.42 - i * 0.07);
    coinGrp.rotation.x = 0.45;
    l3.add(coinGrp);
  }
  const sesameMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.4 });
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 6), sesameMat);
    dot.scale.set(1.5, 0.7, 0.8);
    dot.position.set(Math.cos(a) * 0.25, 0.02, Math.sin(a) * 0.25);
    l3.add(dot);
  }
  root.add(l3);

  return root;
}

function buildDessertGlbScene() {
  const root = new THREE.Group();
  root.name = "dish_dessert";

  // Layer 0: Chilled basalt hexagon slate
  const l0 = makeLayer("layer_0_chilled_slate", 0, -0.35);
  l0.add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.15, 0.09, 6),
      new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.52, metalness: 0.22 })
    )
  );
  root.add(l0);

  // Layer 1: Crispy cocoa sable pastry base
  const l1 = makeLayer("layer_1_pastry_crust", 1, -0.14);
  l1.add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.84, 0.26, 36),
      new THREE.MeshStandardMaterial({ color: 0xb68b54, roughness: 0.62 })
    )
  );
  root.add(l1);

  // Layer 2: Glossy matcha / dark cocoa mousse cylinder + dome
  const l2 = makeLayer("layer_2_mirror_mousse", 2, 0.16);
  const glazeMat = new THREE.MeshPhysicalMaterial({
    color: 0x22c55e,
    roughness: 0.16,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });
  l2.add(new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.78, 0.34, 36), glazeMat));
  const topCap = new THREE.Mesh(new THREE.SphereGeometry(0.74, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.38), glazeMat);
  topCap.scale.set(1, 0.38, 1);
  topCap.position.y = 0.16;
  l2.add(topCap);
  root.add(l2);

  // Layer 3: Proud sculpted 24K gold leaf shard, whipped ganache collar & pistachio jewels atop dome
  const l3 = makeLayer("layer_3_gold_pistachio", 3, 0.6);
  const ganacheRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.54, 0.055, 12, 32),
    new THREE.MeshStandardMaterial({ color: 0x3f2314, roughness: 0.35 })
  );
  ganacheRing.rotation.x = Math.PI / 2;
  ganacheRing.position.y = -0.16;
  l3.add(ganacheRing);

  const gold = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.17, 0),
    new THREE.MeshStandardMaterial({ color: 0xf5b942, metalness: 0.94, roughness: 0.14 })
  );
  gold.scale.set(0.85, 1.35, 0.55);
  gold.rotation.set(0.2, 0.4, -0.18);
  gold.position.y = 0.06;
  l3.add(gold);

  const nutMat = new THREE.MeshStandardMaterial({ color: 0xa3e635, roughness: 0.38 });
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), nutMat);
    nut.scale.set(1.25, 0.85, 0.9);
    nut.position.set(Math.cos(a) * 0.42, -0.09, Math.sin(a) * 0.42);
    l3.add(nut);
  }
  root.add(l3);

  return root;
}

function buildBeverageGlbScene() {
  const root = new THREE.Group();
  root.name = "dish_beverage";

  // Layer 0: Crystal fluted highball tumbler
  const l0 = makeLayer("layer_0_crystal_tumbler", 0, 0.0);
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.48, 1.56, 36, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.35,
      roughness: 0.08,
      metalness: 0.08,
      clearcoat: 1.0,
      side: THREE.DoubleSide,
    })
  );
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.49, 0.49, 0.09, 36),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.24 })
  );
  base.position.y = -0.78;
  l0.add(glass, base);
  root.add(l0);

  // Layer 1: Sparkling yuzu / blood orange infusion + floating crystal ice cubes
  const l1 = makeLayer("layer_1_elixir_ice", 1, -0.05);
  l1.add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.44, 1.24, 32),
      new THREE.MeshPhysicalMaterial({
        color: 0xd9381e,
        roughness: 0.1,
        clearcoat: 0.9,
        transparent: true,
        opacity: 0.9,
      })
    )
  );
  const iceMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0f9ff,
    transparent: true,
    opacity: 0.78,
    roughness: 0.08,
    clearcoat: 1.0,
  });
  for (let i = 0; i < 4; i += 1) {
    const ice = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), iceMat);
    ice.position.set(Math.cos(i * 1.5) * 0.16, 0.44 + (i % 2) * 0.12, Math.sin(i * 1.5) * 0.16);
    ice.rotation.set(i * 0.5, i * 0.8, 0.3);
    l1.add(ice);
  }
  root.add(l1);

  // Layer 2: Citrus wheel rim garnish & brushed metal straw
  const l2 = makeLayer("layer_2_citrus_straw", 2, 0.65);
  const wheel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.29, 0.29, 0.055, 24),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.38 })
  );
  wheel.rotation.z = Math.PI / 2.3;
  wheel.position.set(0.49, 0.1, 0);
  const straw = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 2.02, 14),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.86, roughness: 0.18 })
  );
  straw.rotation.z = -0.18;
  straw.position.set(-0.18, 0.25, 0.08);
  l2.add(wheel, straw);
  root.add(l2);

  return root;
}

const DISH_BUILDERS = {
  ramen: buildRamenGlbScene,
  pizza: buildPizzaGlbScene,
  burger: buildBurgerGlbScene,
  sushi: buildSushiGlbScene,
  bowl: buildBowlGlbScene,
  dessert: buildDessertGlbScene,
  beverage: buildBeverageGlbScene,
};

async function exportAllGlbFiles() {
  const exporter = new GLTFExporter();
  const sizes = {};
  for (const [kind, buildFn] of Object.entries(DISH_BUILDERS)) {
    const sceneGroup = buildFn();
    const buffer = await new Promise((resolve, reject) => {
      exporter.parse(
        sceneGroup,
        (res) => resolve(res),
        (err) => reject(err),
        { binary: true }
      );
    });
    const outPath = path.join(MODELS_DIR, `${kind}.glb`);
    fs.writeFileSync(outPath, Buffer.from(buffer));
    sizes[kind] = fs.statSync(outPath).size;
  }
  return sizes;
}

function startStaticAssetServer() {
  const roots = {
    "/three": path.join(process.cwd(), "node_modules", "three"),
    "/models": MODELS_DIR,
  };
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/render.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>body{margin:0;background:#08090c;overflow:hidden}</style>
<script type="importmap">
{
  "imports": {
    "three": "/three/build/three.module.js",
    "three/addons/": "/three/examples/jsm/"
  }
}
</script>
</head>
<body>
<canvas id="c"></canvas>
<script type="module">
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const loader = new GLTFLoader();

function makeContactShadowTexture() {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  g.addColorStop(0, "rgba(0,0,0,0.72)");
  g.addColorStop(0.6, "rgba(0,0,0,0.28)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(cv);
}

window.renderDishPoster = async (kind, width, height, heroMode) => {
  const canvas = document.getElementById("c");
  canvas.width = width;
  canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(heroMode ? 0x080a10 : 0x0b0e16);
  if (heroMode) {
    scene.fog = new THREE.FogExp2(0x080a10, 0.022);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.85;

  const camera = new THREE.PerspectiveCamera(heroMode ? 40 : 36, width / height, 0.1, 100);
  if (heroMode) {
    camera.position.set(4.1, 2.75, 4.9);
    camera.lookAt(-1.25, 0.15, 0);
  } else if (kind === "pizza") {
    camera.position.set(0.2, 2.35, 3.1);
    camera.lookAt(0, 0.05, 0.12);
  } else if (kind === "beverage") {
    camera.position.set(0.35, 2.1, 3.75);
    camera.lookAt(0, 0.15, 0);
  } else {
    camera.position.set(0.35, 1.95, 3.25);
    camera.lookAt(0, 0.08, 0);
  }

  const key = new THREE.DirectionalLight(0xfff4e2, 2.0);
  key.position.set(4, 6, 4);
  scene.add(key);
  const rimWarm = new THREE.PointLight(0xff6b2c, 12, 18);
  rimWarm.position.set(-2.8, 2.0, -2.2);
  scene.add(rimWarm);
  const rimCool = new THREE.PointLight(0x22d3a6, 9, 18);
  rimCool.position.set(2.8, 1.6, -2.4);
  scene.add(rimCool);

  if (heroMode) {
    const grid = new THREE.GridHelper(32, 32, 0x3b445e, 0x161b29);
    grid.position.y = -0.62;
    scene.add(grid);

    const skyline = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x141b2b, roughness: 0.35, metalness: 0.65 }),
      72
    );
    const d = new THREE.Object3D();
    for (let i = 0; i < 72; i += 1) {
      const a = (i / 72) * Math.PI * 6;
      const r = 4.6 + (i % 10) * 1.1;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const h = (x > 0 && z > 0) ? 0.25 : 0.9 + ((i * 5) % 8) * 0.42;
      d.position.set(x, -0.62 + h / 2, z);
      d.scale.set(0.85, h, 0.85);
      d.updateMatrix();
      skyline.setMatrixAt(i, d.matrix);
    }
    skyline.instanceMatrix.needsUpdate = true;
    scene.add(skyline);

    const arc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, -0.35, -3.2),
      new THREE.Vector3(-0.2, 1.9, -2.4),
      new THREE.Vector3(3.4, -0.35, -1.6),
    ]);
    scene.add(new THREE.Mesh(
      new THREE.TubeGeometry(arc, 48, 0.045, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.85 })
    ));
    const arc2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.6, -0.4, -4.4),
      new THREE.Vector3(1.1, 1.35, -2.8),
      new THREE.Vector3(4.5, -0.35, -0.8),
    ]);
    scene.add(new THREE.Mesh(
      new THREE.TubeGeometry(arc2, 48, 0.035, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x22d3a6, transparent: true, opacity: 0.72 })
    ));
  } else {
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.52, 1.62, 0.06, 48),
      new THREE.MeshStandardMaterial({ color: 0x10131b, roughness: 0.65, metalness: 0.25 })
    );
    pedestal.position.y = -0.62;
    scene.add(pedestal);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.58, 0.015, 10, 64),
      new THREE.MeshBasicMaterial({ color: 0xff6b2c, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.58;
    scene.add(ring);
  }

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({ map: makeContactShadowTexture(), transparent: true, depthWrite: false })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -0.58;
  scene.add(shadowPlane);

  const gltf = await loader.loadAsync("/models/" + kind + ".glb");
  const model = gltf.scene;
  model.rotation.y = heroMode ? -0.45 : -0.35;
  if (heroMode) {
    model.scale.setScalar(1.25);
    model.position.set(0.35, 0.08, 0);
  }
  scene.add(model);

  renderer.render(scene, camera);
  const dataUrl = canvas.toDataURL("image/png");
  envTex.dispose();
  pmrem.dispose();
  renderer.dispose();
  return dataUrl;
};
</script>
</body>
</html>`);
      return;
    }

    const prefix = Object.keys(roots).find((p) => urlPath.startsWith(p));
    if (!prefix) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const rel = urlPath.slice(prefix.length);
    const filePath = path.normalize(path.join(roots[prefix], rel));
    if (!filePath.startsWith(roots[prefix]) || !fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath);
    const mime =
      ext === ".js"
        ? "application/javascript"
        : ext === ".glb"
          ? "model/gltf-binary"
          : "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function renderAllPosters(port) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-webgl", "--ignore-gpu-blocklist"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`http://127.0.0.1:${port}/render.html`, { waitUntil: "networkidle" });

    for (const kind of Object.keys(DISH_BUILDERS)) {
      const dataUrl = await page.evaluate(
        ([k]) => window.renderDishPoster(k, 800, 600, false),
        [kind]
      );
      const buf = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64");
      fs.writeFileSync(path.join(POSTERS_DIR, `${kind}.png`), buf);
      await sharp(buf).webp({ quality: 78 }).toFile(path.join(POSTERS_DIR, `${kind}.webp`));
    }

    const heroUrl = await page.evaluate(() => window.renderDishPoster("ramen", 1280, 720, true));
    const heroBuf = Buffer.from(heroUrl.replace(/^data:image\/png;base64,/, ""), "base64");
    fs.writeFileSync(path.join(POSTERS_DIR, "hero-stage.png"), heroBuf);
    await sharp(heroBuf).webp({ quality: 78 }).toFile(path.join(POSTERS_DIR, "hero-stage.webp"));
  } finally {
    await browser.close();
  }
}

const glbSizes = await exportAllGlbFiles();
console.log("[3D Build] Exported binary .glb culinary models:", glbSizes);

const { server, port } = await startStaticAssetServer();
try {
  await renderAllPosters(port);
  const posterSizes = Object.fromEntries(
    fs
      .readdirSync(POSTERS_DIR)
      .filter((f) => f.endsWith(".png"))
      .map((f) => [f, fs.statSync(path.join(POSTERS_DIR, f)).size])
  );
  console.log("[3D Build] Rendered studio PMREM + AgX posters:", posterSizes);
} finally {
  server.close();
}
