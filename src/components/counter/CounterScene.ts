import * as THREE from "three/webgpu";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import type { WebGPUPathTracer } from "three-gpu-pathtracer/webgpu";
import type { GpuTier } from "@/lib/gpu-runtime";

/**
 * A steel counter with photogrammetry scans of real produce. Where WebGPU is available the still
 * image is path traced: light is bounced through the scene until the noise is gone, then the
 * GPU goes idle. Other browsers get the same scene with conventional lighting.
 */

export type IngredientId = "onion" | "lemon" | "lime" | "ginger" | "pomegranate" | "avocado" | "bun";

interface Placement {
  file: string;
  id?: IngredientId;
  at: [number, number, number];
  turn?: [number, number, number];
  scale?: number;
}

// Decimetres; the counter top is y = 0.
const LAYOUT: Placement[] = [
  { file: "wooden_cutting_board", at: [0, 0, 0.1], turn: [0, 0.12, 0] },
  { file: "yellow_onion", id: "onion", at: [-0.95, 0.4, -0.35], turn: [0, 0.6, 0] },
  { file: "yellow_onion", id: "onion", at: [-0.32, 0.78, -0.62], turn: [1.35, 0.4, 0.3], scale: 0.92 },
  { file: "lemon", id: "lemon", at: [0.98, 0.76, 0.35], turn: [1.5, 0.3, 0.5] },
  { file: "lemon", id: "lemon", at: [1.9, 0.36, 1.55], turn: [1.5, 0.1, 2.1], scale: 0.96 },
  { file: "food_avocado_01", id: "avocado", at: [-0.75, 0.86, 0.75], turn: [1.5, 0, 1.15] },
  { file: "food_ginger_01", id: "ginger", at: [0.95, 0.72, -0.42], turn: [1.52, 0, 0.9], scale: 0.42 },
  { file: "wooden_bowl_01", at: [2.55, 0, -0.95], turn: [0, 0.4, 0] },
  { file: "food_lime_01", id: "lime", at: [2.25, 0.62, -0.95], turn: [0.9, 0.2, 0.4], scale: 1.05 },
  { file: "food_lime_01", id: "lime", at: [2.85, 0.6, -0.6], turn: [0.4, 1.2, 1.1], scale: 1.05 },
  { file: "food_lime_01", id: "lime", at: [2.72, 0.62, -1.4], turn: [1.4, 2.0, 0.2] },
  { file: "food_lime_01", id: "lime", at: [2.5, 1.02, -0.98], turn: [1.1, 0.7, 1.3], scale: 1.05 },
  { file: "food_pomegranate_01", id: "pomegranate", at: [-2.55, 0, -0.35], turn: [0, 0.9, 0] },
  { file: "food_pomegranate_01", id: "pomegranate", at: [-2.05, 0.55, -1.4], turn: [1.2, 0.3, 0.6], scale: 0.94 },
  { file: "hamburger_buns", id: "bun", at: [0.35, 0, -2.15], turn: [0, -0.12, 0] },
];

const VIEW: Record<IngredientId, { look: [number, number, number]; from: [number, number, number] }> = {
  onion: { look: [-0.7, 0.8, -0.45], from: [-1.7, 2.2, 3.4] },
  lemon: { look: [1.2, 0.6, 0.75], from: [2.0, 1.9, 4.1] },
  lime: { look: [2.55, 0.6, -0.95], from: [3.3, 2.7, 2.2] },
  ginger: { look: [0.9, 0.7, -0.3], from: [1.6, 2.2, 3.0] },
  pomegranate: { look: [-2.35, 0.6, -0.75], from: [-3.0, 1.9, 2.7] },
  avocado: { look: [-0.7, 0.8, 0.75], from: [-1.0, 2.0, 4.2] },
  bun: { look: [0.35, 0.4, -2.1], from: [0.6, 2.4, 2.0] },
};
const HOME = { look: [0.1, 0.35, -0.2], from: [0.5, 3.6, 7.4] } as const;

export interface CounterStatus {
  mode: "raster" | "tracing" | "done";
  samples: number;
}

export class CounterScene {
  readonly renderer: THREE.WebGPURenderer;
  traced = false;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private controls: OrbitControls;
  private tracer: WebGPUPathTracer | null = null;
  private pickables: THREE.Object3D[] = [];
  private raf = 0;
  private running = false;
  private disposed = false;
  private dirty = true;
  private goal: { look: THREE.Vector3; from: THREE.Vector3 } | null = null;
  private settledAt = 0;
  private lastStatus = "";
  private maxSamples: number;

  private constructor(
    private host: HTMLElement,
    private opts: { tier: GpuTier; still: boolean; onStatus: (s: CounterStatus) => void; onPick: (id: IngredientId) => void }
  ) {
    const forceWebGL = !("gpu" in navigator);
    this.maxSamples = opts.tier === "ultra" ? 320 : 140;
    this.renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.86;
    this.renderer.shadowMap.enabled = true;
    const el = this.renderer.domElement;
    el.className = "counter-canvas";
    el.setAttribute("aria-hidden", "true");
    el.style.touchAction = "pan-y";
    host.appendChild(el);
    this.camera.position.set(...HOME.from);
    this.controls = new OrbitControls(this.camera, el);
    this.controls.target.set(...HOME.look);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.touches = { ONE: null as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE };
    el.style.touchAction = "pan-y";
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minPolarAngle = 0.25;
    this.controls.minDistance = 2.5;
    this.controls.maxDistance = 11;
    this.controls.addEventListener("start", () => (this.goal = null));
    this.controls.addEventListener("change", this.wake);
    el.addEventListener("click", this.pick);
    this.camera.lookAt(this.controls.target);
  }

  static async create(host: HTMLElement, opts: CounterScene["opts"]): Promise<CounterScene> {
    const s = new CounterScene(host, opts);
    try {
      await s.renderer.init();
      await s.build();
      s.resize();
      return s;
    } catch (e) {
      s.dispose();
      throw e;
    }
  }

  private steel(): THREE.MeshPhysicalMaterial {
    // Brushed stainless: long horizontal scratches in roughness, plus faint use marks.
    const n = 1024;
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgb(0,92,0)";
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 5200; i++) {
      const v = 60 + Math.random() * 74;
      g.strokeStyle = `rgba(0,${v | 0},0,${0.12 + Math.random() * 0.3})`;
      g.lineWidth = 0.4 + Math.random();
      const y = Math.random() * n;
      const x = Math.random() * n;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 90 + Math.random() * 700, y + (Math.random() - 0.5) * 1.2);
      g.stroke();
    }
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(0,${150 + Math.random() * 60},0,.35)`;
      g.lineWidth = 0.7;
      const [x, y, a, l] = [Math.random() * n, Math.random() * n, Math.random() * 6.28, 20 + Math.random() * 120];
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a + 0.3) * l * 1.6, y + Math.sin(a + 0.3) * l * 1.6);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 3);
    t.anisotropy = 8;
    return new THREE.MeshPhysicalMaterial({ color: 0xb9bec1, metalness: 1, roughness: 1, roughnessMap: t });
  }

  private async build() {
    const loader = new GLTFLoader();
    const files = [...new Set(LAYOUT.map((l) => l.file))];
    const [env, ...models] = await Promise.all([
      new HDRLoader().loadAsync("/scans/kitchen.hdr"),
      ...files.map((f) => loader.loadAsync(`/scans/${f}.glb`)),
    ]);
    env.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.55;
    this.scene.environmentRotation.set(0, 2.2, 0);
    this.scene.background = new THREE.Color(0x0e1315);

    const top = new THREE.Mesh(new THREE.BoxGeometry(26, 0.4, 12), this.steel());
    top.position.set(0, -0.2, -1);
    top.receiveShadow = true;
    this.scene.add(top);
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(26, 9, 0.2),
      new THREE.MeshPhysicalMaterial({ color: 0x8d9392, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.12 })
    );
    back.position.set(0, 4.2, -5.4);
    back.receiveShadow = true;
    this.scene.add(back);

    // A window-sized soft key from the left and a small warm heat lamp above the pass.
    const key = new THREE.DirectionalLight(0xfff1de, 2.4);
    key.position.set(-6, 7.5, 3.5);
    key.castShadow = true;
    key.shadow.mapSize.set(4096, 4096);
    key.shadow.radius = 5;
    key.shadow.bias = -0.0004;
    Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 });
    this.scene.add(key);
    const lampMat = (r: number, g: number, b: number) =>
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(r, g, b), emissiveIntensity: 1 });
    const window_ = new THREE.Mesh(new THREE.PlaneGeometry(5, 4), lampMat(7, 7.6, 8.4));
    window_.position.set(-9, 6.2, 1.5);
    window_.lookAt(0, 0, 0);
    this.scene.add(window_);
    const heat = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), lampMat(16, 8.4, 3.4));
    heat.position.set(3.2, 6.6, -1.6);
    heat.rotation.x = Math.PI / 2;
    this.scene.add(heat);

    const byName = new Map(files.map((f, i) => [f, models[i].scene]));
    for (const l of LAYOUT) {
      const o = byName.get(l.file)!.clone();
      o.scale.setScalar(10 * (l.scale ?? 1));
      o.position.set(...l.at);
      if (l.turn) o.rotation.set(...l.turn);
      o.updateMatrixWorld(true);
      // Drop each scan so its lowest point meets the surface it was placed on.
      const box = new THREE.Box3().setFromObject(o, true);
      const onBoard = l.id && Math.abs(l.at[0]) < 1.6 && Math.abs(l.at[2]) < 1.05;
      const inBowl = l.file === "food_lime_01";
      if (!inBowl) o.position.y += (onBoard ? 0.405 : 0) - box.min.y;
      o.traverse((m) => {
        if ((m as THREE.Mesh).isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      if (l.id) {
        o.userData.ingredient = l.id;
        this.pickables.push(o);
      }
      this.scene.add(o);
    }
    this.scene.updateMatrixWorld(true);

    const backend = this.renderer.backend as { isWebGPUBackend?: boolean };
    // Without bounced light the key reads far too bright on bare metal.
    key.intensity = 1.1;
    if (backend.isWebGPUBackend && this.opts.tier !== "low" && !this.opts.still) {
      const { WebGPUPathTracer } = await import("three-gpu-pathtracer/webgpu");
      const t = new WebGPUPathTracer(this.renderer);
      t.maxSamples = this.maxSamples;
      t.maxBounces = 6;
      t.dynamicLowRes = false;
      t.minSamples = 3;
      t.renderDelay = 260;
      t.fadeDuration = 700;
      t.clampIndirect = 6;
      t.filterGlossyFactor = 0.6;
      this.tracer = t;
      key.intensity = 2.4;
      this.traced = true;
      await t.setScene(this.scene, this.camera);
    }
  }

  private wake = () => {
    this.dirty = true;
    this.settledAt = performance.now();
    this.tracer?.updateCamera();
    if (!this.running) this.run();
  };

  private pick = (e: MouseEvent) => {
    const b = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
      this.camera
    );
    let o: THREE.Object3D | null = ray.intersectObjects(this.pickables, true)[0]?.object ?? null;
    while (o && !o.userData.ingredient) o = o.parent;
    if (o) this.opts.onPick(o.userData.ingredient as IngredientId);
  };

  focus(id: IngredientId | null) {
    const v = id ? VIEW[id] : HOME;
    this.goal = { look: new THREE.Vector3(...v.look), from: new THREE.Vector3(...v.from) };
    if (this.opts.still) {
      this.camera.position.copy(this.goal.from);
      this.controls.target.copy(this.goal.look);
      this.goal = null;
    }
    this.wake();
  }

  orbit(dTheta: number, dPhi: number) {
    const off = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    s.theta += dTheta;
    s.phi = THREE.MathUtils.clamp(s.phi + dPhi, 0.25, Math.PI * 0.47);
    this.goal = null;
    this.camera.position.copy(this.controls.target).add(off.setFromSpherical(s));
    this.wake();
  }

  resize() {
    const w = Math.max(2, this.host.clientWidth);
    const h = Math.max(2, this.host.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.opts.tier === "ultra" ? 2 : 1.25);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 58 : 30;
    this.camera.updateProjectionMatrix();
    this.wake();
  }

  private report(s: CounterStatus) {
    const key = `${s.mode}${s.samples}`;
    if (key !== this.lastStatus) {
      this.lastStatus = key;
      this.opts.onStatus(s);
    }
  }

  run() {
    if (this.running || this.disposed) return;
    this.running = true;
    let last = performance.now();
    const tick = async (now: number) => {
      if (!this.running || this.disposed) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (this.goal) {
        const k = 1 - Math.exp(-dt * 4.2);
        this.camera.position.lerp(this.goal.from, k);
        this.controls.target.lerp(this.goal.look, k);
        if (this.camera.position.distanceTo(this.goal.from) < 0.01) this.goal = null;
        this.wake();
      }
      this.controls.update();
      if (this.tracer) {
        this.tracer.renderSample();
        const c = await this.tracer.getSampleCountsAsync().catch(() => null);
        const n = Math.round(c?.avg ?? 0);
        const done = this.tracer.complete;
        this.report({ mode: done ? "done" : n > 0 ? "tracing" : "raster", samples: n });
        if (done && !this.goal) {
          this.running = false; // converged: hold the image without spending another frame
          return;
        }
      } else {
        if (this.dirty) this.renderer.render(this.scene, this.camera);
        this.dirty = false;
        this.report({ mode: "raster", samples: 0 });
        if (now - this.settledAt > 1500 && !this.goal) {
          this.running = false;
          return;
        }
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener("click", this.pick);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      mats.forEach((x) => {
        Object.values(x).forEach((v) => (v as THREE.Texture | null)?.isTexture && (v as THREE.Texture).dispose());
        x.dispose();
      });
    });
    this.scene.environment?.dispose();
    this.tracer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
