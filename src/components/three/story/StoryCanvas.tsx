"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  acquireWebGLSlot,
  createContactShadowMesh,
  createSafeRenderer,
  createViewportPauseController,
  disposeObject3D,
  disposeSafeRenderer,
  getDishModelGlbUrl,
} from "@/components/three/webgl-utils";
import {
  FILL_KEYS,
  NIGHT_KEYS,
  RAYLEIGH_KEYS,
  SUN_AZIMUTH_KEYS,
  SUN_ELEVATION_KEYS,
  TURBIDITY_KEYS,
  clamp01,
  sampleKeys,
  smoothstep,
} from "./story-phases";
import {
  MAX_RIPPLES,
  createLiquidBodyMaterial,
  createLiquidSurfaceMaterial,
  patchCityWindows,
} from "./liquid-materials";

export interface StoryCanvasProps {
  /** Raw scroll progress 0..1, written by the parent on scroll. */
  progressRef: React.MutableRefObject<number>;
  /** Kitchen accent colours from the live restaurant list (one hub each). */
  hubColors: string[];
  /** Hero dish model type for Act 1 (e.g. "ramen"). */
  heroModelType: string;
  onReady: () => void;
  onFail: () => void;
  onEvicted: () => void;
}

interface Pod {
  group: THREE.Group;
  curve: THREE.QuadraticBezierCurve3;
  trail: THREE.Mesh;
  trailSegments: number;
  launchAt: number;
  hero: boolean;
}

const VAULT_RADIUS = 0.5;
const VAULT_HEIGHT = 2.1;
const DOORSTEP = new THREE.Vector3(-5.4, 0, 4.8);
// A river crosses the sunset corridor so the low sun has water to reflect in.
const SUN_DIR_XZ = new THREE.Vector2(-0.55, -0.83).normalize();
const RIVER_CENTER = SUN_DIR_XZ.clone().multiplyScalar(13.5);
const RIVER_HALF_WIDTH = 2.6;

// Camera keyframes: [progress, position, lookAt]
const CAMERA_KEYS: Array<[number, THREE.Vector3, THREE.Vector3]> = [
  [0, new THREE.Vector3(2.5, 1.3, 4.4), new THREE.Vector3(-0.45, 0.95, -0.4)],
  [0.26, new THREE.Vector3(6.2, 3.0, 8.6), new THREE.Vector3(-1.2, 1.5, -3)],
  [0.55, new THREE.Vector3(10.5, 5.6, 12.5), new THREE.Vector3(-2, 1.4, -4)],
  [0.8, new THREE.Vector3(-1.5, 4.0, 13.5), new THREE.Vector3(-4.6, 0.9, 4.2)],
  [1, new THREE.Vector3(-6.4, 2.0, 9.2), new THREE.Vector3(-5.3, 0.8, 3.8)],
];

function sampleCamera(p: number, outPos: THREE.Vector3, outTarget: THREE.Vector3) {
  for (let i = 1; i < CAMERA_KEYS.length; i += 1) {
    const [p1, pos1, t1] = CAMERA_KEYS[i];
    const [p0, pos0, t0] = CAMERA_KEYS[i - 1];
    if (p <= p1 || i === CAMERA_KEYS.length - 1) {
      const t = smoothstep(p0, p1, p);
      outPos.lerpVectors(pos0, pos1, t);
      outTarget.lerpVectors(t0, t1, t);
      return;
    }
  }
}

// Deterministic PRNG so the skyline is identical on every visit.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function StoryCanvas({
  progressRef,
  hubColors,
  heroModelType,
  onReady,
  onFail,
  onEvicted,
}: StoryCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const callbacksRef = useRef({ onReady, onFail, onEvicted });
  useEffect(() => {
    callbacksRef.current = { onReady, onFail, onEvicted };
  }, [onReady, onFail, onEvicted]);
  const hubKey = hubColors.join(",");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;

    const slotRelease = acquireWebGLSlot("story-kitchen-to-doorstep", () => {
      if (!cancelled) callbacksRef.current.onEvicted();
    });

    const renderer = createSafeRenderer(container, {
      alpha: false,
      onContextLost: () => {
        if (!cancelled) callbacksRef.current.onFail();
      },
    });
    if (!renderer) {
      slotRelease();
      callbacksRef.current.onFail();
      return;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.55;

    const isMobile = window.innerWidth < 768;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1b2240, 0.012);
    const camera = new THREE.PerspectiveCamera(isMobile ? 52 : 40, width / height, 0.1, 2500);

    // ---------- SKY (physically based scattering) ----------
    const sky = new Sky();
    sky.scale.setScalar(1800);
    const skyU = sky.material.uniforms;
    skyU.mieCoefficient.value = 0.008;
    skyU.mieDirectionalG.value = 0.9;
    skyU.cloudCoverage.value = 0.32;
    skyU.cloudDensity.value = 0.35;
    scene.add(sky);
    const sunVec = new THREE.Vector3();

    // Stars fade in once the sun is below the horizon.
    const starGeo = new THREE.BufferGeometry();
    const starCount = isMobile ? 500 : 1100;
    const starPos = new Float32Array(starCount * 3);
    const rand = mulberry32(7);
    for (let i = 0; i < starCount; i += 1) {
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(rand() * 0.92);
      const r = 900;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xdfe8ff,
      size: isMobile ? 1.4 : 1.7,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    scene.add(new THREE.Points(starGeo, starMat));

    // ---------- LIGHTS ----------
    const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x1a1410, 0.9);
    scene.add(hemi);
    const sunLight = new THREE.DirectionalLight(0xffe2b8, 2.4);
    scene.add(sunLight);
    const moonLight = new THREE.DirectionalLight(0x7aa2ff, 0);
    moonLight.position.set(-20, 30, -10);
    scene.add(moonLight);
    const vaultGlow = new THREE.PointLight(0xff8a3c, 0, 6, 1.6);
    vaultGlow.position.set(0, 1.2, 0.6);
    scene.add(vaultGlow);

    // ---------- GROUND ----------
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(140, 64),
      new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.92, metalness: 0.05 })
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const plaza = new THREE.Mesh(
      new THREE.CircleGeometry(3.1, 64),
      new THREE.MeshStandardMaterial({ color: 0x15161b, roughness: 0.5, metalness: 0.1 })
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.005;
    scene.add(plaza);

    // ---------- CITY (instanced, windows light up at night) ----------
    const cityUniforms = { uNight: { value: 0 } };
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x2a3040,
      roughness: 0.6,
      metalness: 0.35,
      emissive: 0x000000,
    });
    patchCityWindows(towerMat, cityUniforms);
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    towerGeo.translate(0, 0.5, 0);
    const towerCount = isMobile ? 150 : 260;
    const towers = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
    const litAttr = new Float32Array(towerCount);
    const dummy = new THREE.Object3D();
    const rng = mulberry32(42);
    let placed = 0;
    let guard = 0;
    while (placed < towerCount && guard < towerCount * 20) {
      guard += 1;
      const ang = rng() * Math.PI * 2;
      const dist = 9 + Math.pow(rng(), 0.7) * 30;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      // Keep the camera corridor toward the doorstep and the near plaza open.
      if (Math.hypot(x - DOORSTEP.x, z - DOORSTEP.z) < 3.2) continue;
      if (CAMERA_KEYS.some(([, c]) => Math.hypot(x - c.x, z - c.z) < 6.5)) continue;
      // Sun sits at ~205-245° azimuth (toward -x,-z): keep that skyline low.
      const towardSun = (-x * 0.55 - z * 0.83) / dist;
      const inSunCorridor = towardSun > 0.8;
      if (inSunCorridor && dist < 18) continue;
      const acrossRiver = (x - RIVER_CENTER.x) * SUN_DIR_XZ.x + (z - RIVER_CENTER.y) * SUN_DIR_XZ.y;
      if (Math.abs(acrossRiver) < RIVER_HALF_WIDTH + 1.4) continue;
      const w = 0.9 + rng() * 1.4;
      const d = 0.9 + rng() * 1.4;
      const h = inSunCorridor
        ? 0.8 + rng() * 2.2
        : (1 + rng() * 3) * (1 + (dist / 34) * 2.2);
      dummy.position.set(x, 0, z);
      dummy.rotation.y = Math.round(rng() * 4) * (Math.PI / 2) + (rng() - 0.5) * 0.08;
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      towers.setMatrixAt(placed, dummy.matrix);
      litAttr[placed] = rng();
      placed += 1;
    }
    towers.count = placed;
    towerGeo.setAttribute("aLit", new THREE.InstancedBufferAttribute(litAttr, 1));
    towers.instanceMatrix.needsUpdate = true;
    scene.add(towers);

    // Street lights along two avenues (instanced, glow at night).
    const lampCount = 120;
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0, fog: true });
    const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 6), lampMat, lampCount);
    for (let i = 0; i < lampCount; i += 1) {
      const ring = i % 2 === 0 ? 19 : 26;
      const a = (i / lampCount) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * ring, 0.55, Math.sin(a) * ring);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      lamps.setMatrixAt(i, dummy.matrix);
    }
    scene.add(lamps);

    // ---------- RIVER (mirror for the sunset, sky-lit via the baked IBL) ----------
    const riverMat = new THREE.MeshStandardMaterial({
      color: 0x0a1424,
      metalness: 0.92,
      roughness: 0.14,
      envMapIntensity: 1.6,
    });
    const river = new THREE.Mesh(new THREE.PlaneGeometry(120, RIVER_HALF_WIDTH * 2, 1, 1), riverMat);
    river.rotation.x = -Math.PI / 2;
    // Long axis runs across the sun direction: local x -> (-sun.y, sun.x) on the ground.
    river.rotation.z = Math.atan2(-SUN_DIR_XZ.x, -SUN_DIR_XZ.y);
    river.position.set(RIVER_CENTER.x, 0.015, RIVER_CENTER.y);
    scene.add(river);
    // Shimmering sun-glint strip on the water, strongest at sunset.
    const glintMat = new THREE.MeshBasicMaterial({
      color: 0xffb36b,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glint = new THREE.Mesh(new THREE.PlaneGeometry(1.6, RIVER_HALF_WIDTH * 1.7), glintMat);
    glint.rotation.copy(river.rotation);
    glint.position.set(RIVER_CENTER.x, 0.02, RIVER_CENTER.y);
    scene.add(glint);

    // ---------- NIGHT TRAFFIC (head/tail-light streaks on the boulevards) ----------
    const trafficCount = isMobile ? 36 : 72;
    const trafficMat = new THREE.MeshBasicMaterial({
      vertexColors: false,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const traffic = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.035, 0.05), trafficMat, trafficCount);
    const trafficLanes: Array<{ r: number; a: number; speed: number }> = [];
    const head = new THREE.Color(0xfff4dc);
    const tail = new THREE.Color(0xff3b30);
    const tRand = mulberry32(5);
    for (let i = 0; i < trafficCount; i += 1) {
      const outbound = i % 2 === 0;
      trafficLanes.push({
        r: (i % 4 < 2 ? 19 : 26) + (outbound ? 0.18 : -0.18),
        a: tRand() * Math.PI * 2,
        speed: (outbound ? 1 : -1) * (0.035 + tRand() * 0.03),
      });
      traffic.setColorAt(i, outbound ? head : tail);
    }
    scene.add(traffic);

    // ---------- KITCHEN HUBS (one per live restaurant) ----------
    const hubs: THREE.Vector3[] = [];
    const hubBeams: THREE.MeshBasicMaterial[] = [];
    const hubList = hubKey ? hubKey.split(",") : [];
    const colors = hubList.length > 0 ? hubList : ["#ff6b2c", "#f5b942", "#3b82f6", "#ef4444", "#22d3a6"];
    colors.forEach((hex, i) => {
      const ang = (i / colors.length) * Math.PI * 2 + 2.4;
      const pos = new THREE.Vector3(Math.cos(ang) * 5.6, 0, Math.sin(ang) * 5.6);
      hubs.push(pos);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.5, 0.22, 32),
        new THREE.MeshStandardMaterial({ color: 0x1d212b, metalness: 0.75, roughness: 0.25 })
      );
      base.position.set(pos.x, 0.11, pos.z);
      scene.add(base);
      const beamMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(hex),
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.07, 2.4, 12, 1, true), beamMat);
      beam.position.set(pos.x, 1.3, pos.z);
      scene.add(beam);
      hubBeams.push(beamMat);
    });

    // ---------- ROUTES + COURIER PODS ----------
    const pods: Pod[] = [];
    const dropRand = mulberry32(99);
    // The farthest kitchen delivers to the featured doorstep (longest journey).
    let heroHub = 0;
    hubs.forEach((h, i) => {
      if (h.distanceTo(DOORSTEP) > hubs[heroHub].distanceTo(DOORSTEP)) heroHub = i;
    });
    hubs.forEach((hub, i) => {
      const dest =
        i === heroHub
          ? DOORSTEP.clone()
          : new THREE.Vector3(
              Math.cos(dropRand() * Math.PI * 2) * (8 + dropRand() * 6),
              0,
              Math.sin(dropRand() * Math.PI * 2) * (8 + dropRand() * 6)
            );
      const mid = hub.clone().add(dest).multiplyScalar(0.5);
      mid.y = 2.4 + i * 0.35;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(hub.x, 0.35, hub.z),
        mid,
        new THREE.Vector3(dest.x, 0.35, dest.z)
      );
      const segments = 80;
      const color = new THREE.Color(colors[i % colors.length]);
      const trail = new THREE.Mesh(
        new THREE.TubeGeometry(curve, segments, 0.03, 6, false),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      trail.geometry.setDrawRange(0, 0);
      scene.add(trail);

      const group = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.11, 0.18, 6, 12),
        new THREE.MeshStandardMaterial({
          color: 0xf5f1e8,
          metalness: 0.4,
          roughness: 0.25,
          emissive: color,
          emissiveIntensity: 0.6,
        })
      );
      body.rotation.z = Math.PI / 2;
      group.add(body);
      group.visible = false;
      scene.add(group);
      pods.push({ group, curve, trail, trailSegments: segments, launchAt: 0.24 + i * 0.035, hero: i === heroHub });
    });

    // Doorstep drop-zone ring (Act 4).
    const dropRingMat = new THREE.MeshBasicMaterial({
      color: 0x22d3a6,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const dropRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.48, 64), dropRingMat);
    dropRing.rotation.x = -Math.PI / 2;
    dropRing.position.set(DOORSTEP.x, 0.02, DOORSTEP.z);
    scene.add(dropRing);
    const house = new THREE.Group();
    house.position.set(DOORSTEP.x + 0.1, 0, DOORSTEP.z - 1.05);
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.2, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.85 })
    );
    wall.position.y = 1.1;
    house.add(wall);
    const doorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 1.25, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x6b3d22, roughness: 0.55, metalness: 0.05 })
    );
    doorPanel.position.set(0, 0.63, 0.17);
    house.add(doorPanel);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffb36b, emissiveIntensity: 0 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.36, 0.04), frameMat);
    frame.position.set(0, 0.66, 0.15);
    house.add(frame);
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.08, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: 0.9 })
    );
    step.position.set(0, 0.04, 0.4);
    house.add(step);
    scene.add(house);
    const porchLight = new THREE.PointLight(0xffc27a, 0, 7, 1.4);
    porchLight.position.set(DOORSTEP.x + 0.1, 1.6, DOORSTEP.z - 0.4);
    scene.add(porchLight);

    // ---------- THERMAL VAULT (glass + rising liquid + lid) ----------
    const vault = new THREE.Group();
    vault.position.set(0.35, 0, 0);
    scene.add(vault);

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(VAULT_RADIUS + 0.05, VAULT_RADIUS + 0.05, VAULT_HEIGHT, 64, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        metalness: 0,
        roughness: 0.04,
        transparent: true,
        opacity: 0.16,
        clearcoat: 1,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    glass.position.y = VAULT_HEIGHT / 2 + 0.12;
    vault.add(glass);

    const brass = new THREE.MeshStandardMaterial({ color: 0xb08850, metalness: 0.95, roughness: 0.28 });
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(VAULT_RADIUS + 0.12, VAULT_RADIUS + 0.16, 0.14, 48), brass);
    baseRing.position.y = 0.07;
    vault.add(baseRing);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(VAULT_RADIUS + 0.12, VAULT_RADIUS + 0.12, 0.1, 48), brass);
    vault.add(lid);
    const sealRingMat = new THREE.MeshBasicMaterial({ color: 0xff6b2c, transparent: true, opacity: 0.9 });
    const sealRing = new THREE.Mesh(new THREE.TorusGeometry(VAULT_RADIUS + 0.13, 0.018, 8, 64), sealRingMat);
    sealRing.rotation.x = Math.PI / 2;
    lid.add(sealRing);

    const bodyMat = createLiquidBodyMaterial();
    const liquidBody = new THREE.Mesh(new THREE.CylinderGeometry(VAULT_RADIUS, VAULT_RADIUS, 1, 48, 1, true), bodyMat);
    vault.add(liquidBody);
    const surfaceMat = createLiquidSurfaceMaterial();
    surfaceMat.uniforms.uRadius.value = VAULT_RADIUS;
    const surface = new THREE.Mesh(new THREE.CircleGeometry(VAULT_RADIUS, 96), surfaceMat);
    surface.rotation.x = -Math.PI / 2;
    vault.add(surface);

    // Steam: cheap billboarded points, only while the liquid is hot and visible.
    const steamCount = 70;
    const steamGeo = new THREE.BufferGeometry();
    const steamPos = new Float32Array(steamCount * 3);
    const steamSeed = new Float32Array(steamCount);
    for (let i = 0; i < steamCount; i += 1) steamSeed[i] = Math.random();
    steamGeo.setAttribute("position", new THREE.BufferAttribute(steamPos, 3));
    const steamMat = new THREE.PointsMaterial({
      color: 0xf3e9dc,
      size: 0.07,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const steam = new THREE.Points(steamGeo, steamMat);
    vault.add(steam);

    // Embers: warm sparks drifting up from the full, glowing vault at night.
    const emberCount = 46;
    const emberGeo = new THREE.BufferGeometry();
    const emberPos = new Float32Array(emberCount * 3);
    const emberSeed = new Float32Array(emberCount);
    for (let i = 0; i < emberCount; i += 1) emberSeed[i] = Math.random();
    emberGeo.setAttribute("position", new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: 0xff8a3c,
      size: 0.045,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    vault.add(new THREE.Points(emberGeo, emberMat));

    const shadow = createContactShadowMesh(2.4, 0.01);
    shadow.position.set(-0.4, 0.01, 0.4);
    scene.add(shadow);

    // ---------- HERO DISH (Act 1 foreground, real GLB asset) ----------
    const dishRoot = new THREE.Group();
    dishRoot.position.set(-1.35, 0, 0.75);
    scene.add(dishRoot);
    const loader = new GLTFLoader();
    loader.loadAsync(getDishModelGlbUrl(heroModelType)).then(
      (gltf) => {
        if (cancelled) {
          disposeObject3D(gltf.scene);
          return;
        }
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        const s = 1.5 / Math.max(size.x, size.z, 0.001);
        gltf.scene.scale.setScalar(s);
        const box2 = new THREE.Box3().setFromObject(gltf.scene);
        gltf.scene.position.y -= box2.min.y;
        dishRoot.add(gltf.scene);
      },
      () => {
        // Dish is decorative; the story still works without it.
      }
    );

    // ---------- ENVIRONMENT (sky baked into PMREM at 3 phases) ----------
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTargets: THREE.WebGLRenderTarget[] = [];
    const envScene = new THREE.Scene();
    function setSkyFor(p: number) {
      const elev = THREE.MathUtils.degToRad(sampleKeys(SUN_ELEVATION_KEYS, p));
      const azim = THREE.MathUtils.degToRad(sampleKeys(SUN_AZIMUTH_KEYS, p));
      sunVec.setFromSphericalCoords(1, Math.PI / 2 - elev, azim);
      skyU.sunPosition.value.copy(sunVec);
      skyU.turbidity.value = sampleKeys(TURBIDITY_KEYS, p);
      skyU.rayleigh.value = sampleKeys(RAYLEIGH_KEYS, p);
    }
    const bakeEnv = () => {
      if (cancelled) return;
      for (const p of [0.05, 0.45, 0.85]) {
        setSkyFor(p);
        envScene.add(sky);
        envTargets.push(pmrem.fromScene(envScene, 0, 1, 2000));
      }
      scene.add(sky);
      scene.environmentIntensity = 0.45;
      dirty = true;
    };

    // ---------- INTERACTION: ripples on the liquid ----------
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let rippleIndex = 0;
    let lastRippleAt = 0;
    const lastRipplePoint = new THREE.Vector2(99, 99);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let elapsed = 0;

    function addRippleAt(clientX: number, clientY: number, strength: number, force: boolean) {
      const rect = renderer!.domElement.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObject(surface, false)[0];
      if (!hit) return;
      const local = surface.worldToLocal(hit.point.clone());
      const pt = new THREE.Vector2(local.x, local.y);
      if (!force && (elapsed - lastRippleAt < 0.09 || pt.distanceTo(lastRipplePoint) < 0.07)) return;
      lastRippleAt = elapsed;
      lastRipplePoint.copy(pt);
      const slot = surfaceMat.uniforms.uRipples.value[rippleIndex] as THREE.Vector4;
      slot.set(pt.x, pt.y, elapsed, strength);
      rippleIndex = (rippleIndex + 1) % MAX_RIPPLES;
      ripplesActiveUntil = elapsed + 3.2;
      dirty = true;
      wake();
    }
    let ripplesActiveUntil = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (reduceMotion || e.pointerType === "touch") return;
      addRippleAt(e.clientX, e.clientY, 0.55, false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (reduceMotion) return;
      addRippleAt(e.clientX, e.clientY, 1, true);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });

    // ---------- FRAME LOOP ----------
    let smoothP = clamp01(progressRef.current);
    let velocity = 0;
    let dirty = true;
    let rafId = 0;
    let running = false;
    let viewportActive = true;
    let lastTime = performance.now();
    let readyFired = false;
    let lastEnvIndex = -1;
    const camPos = new THREE.Vector3();
    const camTarget = new THREE.Vector3();
    const fogDay = new THREE.Color(0xc9a27a);
    const fogDusk = new THREE.Color(0x5a3550);
    const fogNight = new THREE.Color(0x0b1024);
    const fogColor = new THREE.Color();
    const sunDay = new THREE.Color(0xffe2b8);
    const sunDusk = new THREE.Color(0xff7a3d);
    const tmpPos = new THREE.Vector3();
    const tmpTan = new THREE.Vector3();

    function wake() {
      if (cancelled || !viewportActive || running) return;
      running = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
    function sleep() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      running = false;
    }

    function tick(now: number) {
      if (cancelled) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      // Critically damped spring toward the scroll target (no scroll hijacking).
      const target = clamp01(progressRef.current);
      const k = 9;
      const accel = k * k * (target - smoothP) - 2 * k * velocity;
      velocity += accel * dt;
      smoothP += velocity * dt;
      if (reduceMotion) {
        smoothP = target;
        velocity = 0;
      }
      const moving = Math.abs(target - smoothP) > 0.0005 || Math.abs(velocity) > 0.0005;
      const p = clamp01(smoothP);

      // Sky + lights
      setSkyFor(p);
      skyU.time.value = elapsed;
      const night = sampleKeys(NIGHT_KEYS, p);
      const elevDeg = sampleKeys(SUN_ELEVATION_KEYS, p);
      sunLight.position.copy(sunVec).multiplyScalar(40);
      const dusk = smoothstep(18, 1, elevDeg);
      sunLight.color.copy(sunDay).lerp(sunDusk, dusk);
      sunLight.intensity = 2.1 * (1 - smoothstep(4, -4, elevDeg));
      moonLight.intensity = 0.55 * night;
      hemi.intensity = 0.9 - 0.62 * night;
      renderer!.toneMappingExposure = 0.46 - 0.06 * night;
      starMat.opacity = smoothstep(0.45, 0.9, night);
      if (night < 0.5) fogColor.copy(fogDay).lerp(fogDusk, night * 2);
      else fogColor.copy(fogDusk).lerp(fogNight, (night - 0.5) * 2);
      (scene.fog as THREE.FogExp2).color.copy(fogColor);
      cityUniforms.uNight.value = night;
      lampMat.opacity = smoothstep(0.3, 0.8, night);
      hubBeams.forEach((m) => (m.opacity = 0.18 + 0.42 * night));

      if (envTargets.length === 3) {
        const idx = p < 0.3 ? 0 : p < 0.66 ? 1 : 2;
        if (idx !== lastEnvIndex) {
          scene.environment = envTargets[idx].texture;
          lastEnvIndex = idx;
        }
      }

      // Thermal Vault: liquid level is the story's "heat locked in" signal.
      const fill = sampleKeys(FILL_KEYS, p);
      const liquidH = Math.max(0.02, fill * (VAULT_HEIGHT - 0.12));
      liquidBody.scale.y = liquidH;
      liquidBody.position.y = 0.14 + liquidH / 2;
      surface.position.y = 0.14 + liquidH;
      const pouring = Math.abs(velocity) * 6;
      surfaceMat.uniforms.uAgitation.value = 1 + Math.min(3, pouring);
      surfaceMat.uniforms.uTime.value = elapsed;
      surfaceMat.uniforms.uSunDir.value.copy(sunVec.y > 0 ? sunVec : moonLight.position).normalize();
      surfaceMat.uniforms.uSunColor.value.copy(sunVec.y > 0 ? sunLight.color : moonLight.color);
      surfaceMat.uniforms.uSkyColor.value.copy(fogColor);
      surfaceMat.uniforms.uHeat.value = 0.35 + 0.45 * night;
      bodyMat.uniforms.uTime.value = elapsed;
      bodyMat.uniforms.uHeat.value = 0.4 + 0.5 * night;
      vaultGlow.intensity = 3.2 * night * fill;

      // Lid seats and seal turns emerald on arrival.
      const seal = smoothstep(0.86, 0.95, p);
      lid.position.y = VAULT_HEIGHT + 0.17 + (1 - seal) * 0.32;
      lid.rotation.y = (1 - seal) * 0.6;
      sealRingMat.color.setHex(seal > 0.98 ? 0x22d3a6 : 0xff6b2c);

      // Steam rises from the open vault until it's sealed.
      steamMat.opacity = (1 - seal) * 0.42 * smoothstep(0.08, 0.2, fill);
      if (steamMat.opacity > 0.01) {
        for (let i = 0; i < steamCount; i += 1) {
          const life = (elapsed * 0.35 + steamSeed[i]) % 1;
          const a = steamSeed[i] * Math.PI * 2 + life * 2.2;
          const rr = 0.12 + life * 0.25;
          steamPos[i * 3] = Math.cos(a) * rr * (0.4 + steamSeed[i]);
          steamPos[i * 3 + 1] = surface.position.y + 0.05 + life * 1.3;
          steamPos[i * 3 + 2] = Math.sin(a) * rr * (0.4 + steamSeed[i]);
        }
        steamGeo.attributes.position.needsUpdate = true;
      }

      // Embers rise only once the vault is full and the city is dark.
      emberMat.opacity = smoothstep(0.35, 0.8, night) * smoothstep(0.5, 0.9, fill) * (1 - seal * 0.7);
      if (emberMat.opacity > 0.01) {
        for (let i = 0; i < emberCount; i += 1) {
          const life = (elapsed * 0.22 + emberSeed[i]) % 1;
          const a = emberSeed[i] * 40 + elapsed * 0.6;
          const rr = 0.2 + emberSeed[i] * 0.5 + life * 0.35;
          emberPos[i * 3] = Math.cos(a) * rr;
          emberPos[i * 3 + 1] = surface.position.y + 0.1 + life * 2.4;
          emberPos[i * 3 + 2] = Math.sin(a) * rr;
        }
        emberGeo.attributes.position.needsUpdate = true;
      }

      // River glint follows the sunset; traffic streaks flow once it's dark.
      glintMat.opacity = 0.55 * smoothstep(14, 2, elevDeg) * (1 - smoothstep(0.6, 0.9, night));
      glint.scale.x = 1 + 0.15 * Math.sin(elapsed * 2.3);
      trafficMat.opacity = smoothstep(0.25, 0.75, night);
      if (trafficMat.opacity > 0.01) {
        for (let i = 0; i < trafficCount; i += 1) {
          const lane = trafficLanes[i];
          lane.a += lane.speed * dt;
          const x = Math.cos(lane.a) * lane.r;
          const z = Math.sin(lane.a) * lane.r;
          dummy.position.set(x, 0.12, z);
          dummy.rotation.set(0, -lane.a - Math.PI / 2, 0); // align with the lane tangent
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          traffic.setMatrixAt(i, dummy.matrix);
        }
        traffic.instanceMatrix.needsUpdate = true;
      }

      // Courier pods launch from each kitchen and draw their route trails.
      pods.forEach((pod, i) => {
        const t = clamp01((p - pod.launchAt) / (pod.hero ? 0.62 : 0.42));
        pod.group.visible = t > 0.001 && t < 0.999;
        pod.trail.geometry.setDrawRange(0, Math.floor(t * pod.trailSegments) * 6 * 6);
        if (pod.group.visible) {
          pod.curve.getPointAt(t, tmpPos);
          pod.curve.getTangentAt(t, tmpTan);
          pod.group.position.copy(tmpPos);
          pod.group.position.y += Math.sin(elapsed * 3 + i) * 0.03;
          pod.group.lookAt(tmpPos.add(tmpTan));
        }
      });

      const arrive = smoothstep(0.84, 0.96, p);
      dropRingMat.opacity = arrive * (0.55 + 0.35 * Math.sin(elapsed * 4));
      dropRing.scale.setScalar(1 + arrive * 0.18 * (0.5 + 0.5 * Math.sin(elapsed * 4)));
      porchLight.intensity = 5 * night;
      frameMat.emissiveIntensity = 1.2 * night;

      // Camera rides the story path; aspect-aware so portrait phones see the scene.
      sampleCamera(p, camPos, camTarget);
      if (camera.aspect < 1) {
        camPos.sub(camTarget).multiplyScalar(1 + (1 - camera.aspect) * 0.9).add(camTarget);
      }
      camera.position.copy(camPos);
      camera.lookAt(camTarget);

      renderer!.render(scene, camera);
      if (!readyFired) {
        readyFired = true;
        callbacksRef.current.onReady();
        // Bake sky IBL after first paint so it never delays the first frame.
        window.setTimeout(bakeEnv, 60);
      }

      // Keep animating while the section is on screen: waves, steam and pods are
      // continuous. Drop to sleep only when nothing changes (reduced motion).
      const idleStill =
        reduceMotion && !moving && elapsed > ripplesActiveUntil && !dirty;
      dirty = false;
      if (idleStill) {
        running = false;
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(tick);
    }

    const pauseCtrl = createViewportPauseController(container, (active) => {
      viewportActive = active;
      if (active) wake();
      else sleep();
    });
    viewportActive = pauseCtrl.isActive();

    const onScroll = () => {
      dirty = true;
      wake();
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.fov = w < 768 ? 52 : 40;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      dirty = true;
      wake();
    });
    ro.observe(container);
    wake();

    return () => {
      cancelled = true;
      sleep();
      pauseCtrl.dispose();
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      scene.environment = null;
      envTargets.forEach((rt) => rt.dispose());
      pmrem.dispose();
      disposeObject3D(scene);
      sky.geometry.dispose();
      sky.material.dispose();
      disposeSafeRenderer(renderer);
      slotRelease();
    };
  }, [progressRef, hubKey, heroModelType]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="absolute inset-0 h-full w-full"
      data-testid="story-canvas"
    />
  );
}
