# ADR 004: Poster-First 3D GLTF Pipeline, Single WebGL Slot & Geographic Ops

- **Status:** Replaced by [ADR 005](./005-photographs-scans-and-a-real-city.md) in December 2026. The files below no longer exist.
- **Files:** [`scripts/build-food-glb.mjs`](../../scripts/build-food-glb.mjs), [`src/components/three/webgl-utils.ts`](../../src/components/three/webgl-utils.ts), [`src/components/three/DishShowcase3D.tsx`](../../src/components/three/DishShowcase3D.tsx), [`src/components/three/LandingHeroScene3D.tsx`](../../src/components/three/LandingHeroScene3D.tsx), [`src/components/three/OrderEvidence3D.tsx`](../../src/components/three/OrderEvidence3D.tsx), [`src/components/three/SpatialOpsScene3D.tsx`](../../src/components/three/SpatialOpsScene3D.tsx), [`src/components/landing/LandingIslands.tsx`](../../src/components/landing/LandingIslands.tsx), [`src/app/page.tsx`](../../src/app/page.tsx)

## Context
The prior Three.js layer eagerly loaded WebGL scenes in the initial `/` JS bundle (creating 2 concurrent WebGL contexts, `4.66s` LCP, no environment lighting, runtime primitive dish geometry, `preserveDrawingBuffer: true`, unused shadow-map passes, offscreen RAF burn, no keyboard/ARIA controls, and a non-geographic ops grid).

## Decision
1. **Build-Time Studio GLTF + WebP/PNG Pipeline (`npm run build:3d`):**
   - `scripts/build-food-glb.mjs` exports multi-layer dish scenes (`layer_0_*` through `layer_2_*` with `userData.layerIndex` & `baseY` metadata for X-Ray explosion) to `public/models/{ramen,pizza,burger,sushi,bowl,dessert,beverage}.glb`, alongside studio renders converted with `sharp` to `public/posters/*.{webp,png}` (`9.5 KB–27.4 KB` WebP).
   - Runtime viewers (`DishShowcase3D`, `LandingHeroScene3D`, `OrderEvidence3D`) load `.glb` assets via `GLTFLoader`, lit with `PMREMGenerator` + `RoomEnvironment` IBL (`attachStudioEnvironment`), `THREE.AgXToneMapping` (`1.08` exposure), and baked radial contact shadow meshes (`createContactShadowMesh`) instead of runtime shadow-map passes.
2. **Poster-First LCP & Lazy Three.js Isolation:**
   - Hero and card grids render server HTML + static `.webp` studio posters immediately with zero Three.js in the initial route chunk.
   - `next/dynamic(..., { ssr: false })` mounts WebGL viewers only upon explicit user interaction (`Dish Craft`, `Orbit 3D Model`, `Explode Layers`, `Inspect 3D`).
   - Font optimization (`Fraunces` & `Space Grotesk` with `display: "optional"`) paired with system monospace prevents layout shifts (`CLS = 0`) and main-thread stalls.
3. **Single-Context Eviction, Zero Offscreen Frames & Resilience:**
   - `acquireWebGLSlot()` / `releaseWebGLSlot()` enforces at most `1` active `WebGLRenderer` across the viewport, evicting background viewers before mounting a new one.
   - `createViewportPauseController()` pairs `IntersectionObserver` with `document.visibilitychange` so hidden/offscreen viewers render `0` RAF frames.
   - `createSafeRenderer()` disables `preserveDrawingBuffer` and `shadowMap`, caps mobile pixel ratio at `<= 1.25`, and binds `webglcontextlost`/`webglcontextrestored` fallbacks cleanly to static posters.
4. **Geographic Operations Scene & Accessibility:**
   - `SpatialOpsScene3D` maps real restaurant & customer `lat`/`lng` coordinates via equirectangular projection (`projectGeoToWorld`) and renders active courier pods via a single `InstancedMesh` draw call.
   - Every viewer exposes `role="region"`, `aria-describedby` screen-reader telemetry summaries, and `bindAccessibleOrbitControls()` keyboard controls (`ArrowLeft/Right/Up/Down`, `+`/`-`, `0` reset).

## Consequences
- Verified by Mobile Lighthouse CI (`Perf 93–100`, `A11y 100`, `LCP 761–937ms`, `TBT 51–180ms`, `CLS 0` across all 5 target routes) and Playwright `tests/visual-3d-gates.mjs` (`0` initial Three.js on `/`, `<= 1` WebGL context, `0` offscreen RAF frames, `0px` mobile overflow).
