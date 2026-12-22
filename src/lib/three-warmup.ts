import * as THREE from "three";
import type { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { breathe } from "./gpu-runtime";

/**
 * Building a scene's shaders takes the graphics driver a second or two. Left to the first frame, the
 * whole page freezes meanwhile. These start every shader early and wait without blocking.
 */

/** three.js builds different shaders for drawing to the screen and into a texture, so it has to know which. */
function start(renderer: THREE.WebGLRenderer, root: THREE.Object3D, camera: THREE.Camera, intoTexture: boolean) {
  const target = intoTexture ? new THREE.WebGLRenderTarget(1, 1) : null;
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.compile(root, camera);
  renderer.setRenderTarget(before);
  target?.dispose();
}

/** Shadows and ambient occlusion draw the whole scene again in another material, so lend it to every mesh for a moment. */
function startWith(
  material: (mesh: THREE.Mesh) => THREE.Material,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
) {
  const own = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      own.set(o, o.material);
      o.material = material(o);
    }
  });
  start(renderer, scene, camera, true);
  own.forEach((m, mesh) => (mesh.material = m));
}

/** One quad per material is all three.js needs. It builds another shader for shapes that have normals. */
function quads(materials: Iterable<THREE.Material>, normals: boolean): THREE.Group {
  const plane = new THREE.PlaneGeometry(2, 2);
  if (!normals) plane.deleteAttribute("normal");
  const group = new THREE.Group();
  for (const m of materials) group.add(new THREE.Mesh(plane, m));
  return group;
}

type Program = NonNullable<THREE.WebGLInfo["programs"]>[number] & { isReady: () => boolean };

async function finish(renderer: THREE.WebGLRenderer) {
  const programs = () => (renderer.info.programs ?? []) as Program[];
  while (programs().some((p) => !p.isReady())) await new Promise((r) => setTimeout(r, 16));
  // three.js asks each shader for its inputs on first use. Asked now that is instant; asked during the
  // first frame, every question waits for all the drawing queued before it.
  programs().forEach((p) => {
    p.getUniforms();
    p.getAttributes();
  });
}

/** The scene, and every post-processing step that will run over it. */
export async function warmUpScene(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  composer: EffectComposer | null
): Promise<void> {
  const steps = (composer?.passes ?? [])
    .flatMap((pass) => Object.values(pass).flat())
    .filter((v): v is THREE.Material => v instanceof THREE.Material);
  const isNormal = (m: THREE.Material) => m instanceof THREE.MeshNormalMaterial;

  start(renderer, scene, camera, composer !== null);
  await breathe();
  start(renderer, quads(steps.filter((m) => !isNormal(m)), false), camera, true);
  await breathe();
  steps.filter(isNormal).forEach((m) => startWith(() => m, renderer, scene, camera));
  // Shadows are drawn from the inside of each shape.
  const shadow = new THREE.MeshDepthMaterial({ side: THREE.BackSide });
  if (renderer.shadowMap.enabled) startWith((mesh) => mesh.customDepthMaterial ?? shadow, renderer, scene, camera);
  await finish(renderer);
}

interface CubeDrawer {
  render: (target: unknown, level: number, material: THREE.Material) => void;
}

/**
 * The environment map only creates its shaders while it is being drawn. Running it once with drawing
 * switched off hands them over. If a later three.js renames the part used here, the only loss is a stutter.
 */
export async function warmUpSky(renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator, sky: THREE.Material): Promise<void> {
  const drawer = (pmrem as unknown as { _cubeMapGenerator?: CubeDrawer })._cubeMapGenerator;
  const materials = new Set([sky]);
  if (drawer) {
    drawer.render = (_target, _level, material) => void materials.add(material);
    try {
      pmrem.fromScene(new THREE.Scene(), 0.02).dispose();
    } finally {
      Reflect.deleteProperty(drawer, "render");
    }
  }
  start(renderer, quads(materials, true), new THREE.Camera(), true);
  await finish(renderer);
}
