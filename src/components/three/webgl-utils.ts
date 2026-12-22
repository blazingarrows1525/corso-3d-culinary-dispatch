import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type DishModelKey =
  | "ramen"
  | "pizza"
  | "burger"
  | "sushi"
  | "bowl"
  | "dessert"
  | "beverage";

const VALID_DISH_MODELS = new Set<DishModelKey>([
  "ramen",
  "pizza",
  "burger",
  "sushi",
  "bowl",
  "dessert",
  "beverage",
]);

export function resolveDishModelKey(modelType?: string): DishModelKey {
  if (modelType && VALID_DISH_MODELS.has(modelType as DishModelKey)) {
    return modelType as DishModelKey;
  }
  return "ramen";
}

export function getDishModelGlbUrl(modelType?: string): string {
  return `/models/${resolveDishModelKey(modelType)}.glb`;
}

export function getDishPosterUrl(modelType?: string): string {
  return `/posters/${resolveDishModelKey(modelType)}.webp`;
}

export interface SafeRendererOptions {
  alpha?: boolean;
  antialias?: boolean;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

const rendererCleanupMap = new WeakMap<THREE.WebGLRenderer, () => void>();

export function createSafeRenderer(
  container: HTMLElement,
  options?: SafeRendererOptions
): THREE.WebGLRenderer | null {
  try {
    const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
    const renderer = new THREE.WebGLRenderer({
      antialias: options?.antialias ?? !isMobile,
      alpha: options?.alpha ?? true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });

    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    renderer.setPixelRatio(Math.min(dpr, isMobile ? 1.25 : 2));
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = false;

    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    const handleLost = (ev: Event) => {
      ev.preventDefault();
      options?.onContextLost?.();
    };
    const handleRestored = () => {
      options?.onContextRestored?.();
    };
    renderer.domElement.addEventListener("webglcontextlost", handleLost);
    renderer.domElement.addEventListener("webglcontextrestored", handleRestored);

    rendererCleanupMap.set(renderer, () => {
      renderer.domElement.removeEventListener("webglcontextlost", handleLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleRestored);
    });

    container.innerHTML = "";
    container.appendChild(renderer.domElement);
    return renderer;
  } catch {
    return null;
  }
}

export function disposeSafeRenderer(renderer: THREE.WebGLRenderer | null): void {
  if (!renderer) return;
  const cleanup = rendererCleanupMap.get(renderer);
  if (cleanup) {
    cleanup();
    rendererCleanupMap.delete(renderer);
  }
  renderer.dispose();
}

/**
 * Attaches PMREM studio IBL using Three's RoomEnvironment and returns a disposer.
 */
export function attachStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  intensity = 0.88
): () => void {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = intensity;
  envScene.dispose();
  pmrem.dispose();

  return () => {
    if (scene.environment === envRT.texture) {
      scene.environment = null;
    }
    envRT.dispose();
  };
}

/**
 * Baked radial gradient contact shadow plane (replaces expensive shadowMap passes).
 */
export function createContactShadowMesh(size = 2.6, y = -0.58): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, "rgba(0,0,0,0.68)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.28)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  return mesh;
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (
      (obj as THREE.Mesh).isMesh ||
      (obj as THREE.Points).isPoints ||
      (obj as THREE.Line).isLine
    ) {
      const renderable = obj as THREE.Mesh;
      if (renderable.geometry) {
        renderable.geometry.dispose();
      }
      if (renderable.material) {
        const mats = Array.isArray(renderable.material)
          ? renderable.material
          : [renderable.material];
        for (const m of mats) {
          const maybeMap = (m as THREE.MeshBasicMaterial).map;
          if (maybeMap) maybeMap.dispose();
          m.dispose();
        }
      }
    }
  });
}

export { acquireWebGLSlot, createViewportPauseController } from "@/lib/gpu-runtime";

// ---------------------------------------------------------------------------
// Accessible Keyboard Orbit Controls (Arrow keys, +/- zoom, 0 reset)
// ---------------------------------------------------------------------------

export function bindAccessibleOrbitControls(
  element: HTMLElement,
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  initialPosition: THREE.Vector3,
  initialTarget: THREE.Vector3,
  onInteract: () => void
): () => void {
  const spherical = new THREE.Spherical();
  const offset = new THREE.Vector3();

  const handleKeyDown = (e: KeyboardEvent) => {
    const rotateStep = 0.14;
    const zoomFactor = 0.88;
    let handled = true;

    offset.copy(camera.position).sub(controls.target);
    spherical.setFromVector3(offset);

    switch (e.key) {
      case "ArrowLeft":
        spherical.theta += rotateStep;
        break;
      case "ArrowRight":
        spherical.theta -= rotateStep;
        break;
      case "ArrowUp":
        spherical.phi = Math.max(0.22, spherical.phi - rotateStep);
        break;
      case "ArrowDown":
        spherical.phi = Math.min(Math.PI * 0.48, spherical.phi + rotateStep);
        break;
      case "+":
      case "=":
        spherical.radius = Math.max(controls.minDistance || 1.2, spherical.radius * zoomFactor);
        break;
      case "-":
      case "_":
        spherical.radius = Math.min(controls.maxDistance || 22, spherical.radius / zoomFactor);
        break;
      case "0":
        camera.position.copy(initialPosition);
        controls.target.copy(initialTarget);
        controls.update();
        onInteract();
        e.preventDefault();
        return;
      default:
        handled = false;
    }

    if (handled) {
      e.preventDefault();
      offset.setFromSpherical(spherical);
      camera.position.copy(controls.target).add(offset);
      controls.update();
      onInteract();
    }
  };

  element.addEventListener("keydown", handleKeyDown);
  return () => {
    element.removeEventListener("keydown", handleKeyDown);
  };
}
