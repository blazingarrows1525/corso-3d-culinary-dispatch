# ADR 005: Photographs, scans and a real city

- **Status:** Accepted, December 2026. Replaces [ADR 004](./004-3d-poster-first-gltf-pipeline.md).
- **Files:** [`src/lib/gpu-runtime.ts`](../../src/lib/gpu-runtime.ts), [`src/components/photo/`](../../src/components/photo), [`src/components/city/`](../../src/components/city), [`src/components/counter/`](../../src/components/counter), [`scripts/build_photo_assets.py`](../../scripts/build_photo_assets.py), [`scripts/city/build_city.py`](../../scripts/city/build_city.py)

## Context
Dishes were modelled in code from spheres and cylinders. However well they were lit, they looked like toys, and food has to look like food. The map was a grid of invented blocks.

## Decision
Start from things that exist and let the GPU do something useful with them.

1. **Photo lens** (raw WebGL2, no three.js). Every dish is a real photograph. A depth map and a food mask, worked out offline by Depth Anything V2 and BiRefNet, give it relief, movable light and steam, and a lens that shows a modelled heat field. The heat view is labelled as modelled wherever it appears.
2. **City** (three.js, loaded when it comes near the screen). 20,482 Lower Manhattan buildings with their real footprints and heights, from NYC Open Data, on OpenStreetMap streets. Couriers follow the street network. The sun is where New York's sun is and the weather is live.
3. **Counter** (three.js and three-gpu-pathtracer). Photogrammetry scans from Poly Haven, ray traced in the browser on capable GPUs and rasterised on others.

Rules every scene keeps:

- The photograph or a still is in the HTML and is what gets measured as the largest paint. The canvas arrives on top of it.
- No three.js in the first load. At most two live WebGL contexts; the oldest is dropped first.
- Nothing is drawn while a scene is off screen or its tab is hidden.
- Software renderers and the "off" setting get photographs. Reduced motion gets one finished frame.
- Every scene has a name, a written description and keyboard control.
- A resolution governor lowers the pixel count when frames get slow, so slower GPUs stay smooth.

## Consequences
- `public/food`, `public/scans` and `public/city` hold about 17 MB, fetched as needed. The first load of a page only takes the photographs it shows.
- Sources and licences are listed at `/credits`, and shipping a new photo means adding a line there.
- [`tests/visual-3d-gates.mjs`](../../tests/visual-3d-gates.mjs) checks the rules above in a real browser. It needs a GPU, so it runs locally rather than in CI.
