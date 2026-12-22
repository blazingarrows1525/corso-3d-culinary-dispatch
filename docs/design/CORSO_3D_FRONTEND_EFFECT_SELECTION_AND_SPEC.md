# CORSO: 3D Front-End Effect Selection and Design Spec

> Replaced by [ADR 005](../adr/005-photographs-scans-and-a-real-city.md) in December 2026. Kept as a record of the earlier design.

> Source: *"10 Interactive Website Effects"* (.docx), scored against CORSO's product, brand, current three.js stack, and the audit in `docs/audit/CORSO_AUDIT_AND_MASTER_PROMPT.md`.
> Status: design only. No code has been touched, because another agent is changing `src/` right now. Implement this after those changes land.

---

## 1. Verdict

**One effect on its own:** **#7 Sunset Scroll**, scoring 91/100. It is the only effect that turns the 3D city CORSO already has into a story ("lunch rush to dinner rush, kitchen to doorstep") instead of adding decoration on top.

**Recommended:** a **3-effect hybrid** (two primary effects plus a UI layer), scoring **≈88/100** after integration costs. One small sub-effect comes along for free:

| Layer | Effect | Role in CORSO |
|---|---|---|
| Primary: world | **#7 Sunset Scroll** | The landing page's 3D city moves from golden hour to sunset to night as you scroll. The lighting is driven by a physically based sky. |
| Primary: product truth | **#4 Pour Scroll** | A liquid surface (broth for soups, a thermal-gel line for cold-chain orders) rises with **real progress**: scroll on landing, `progress_pct` on the order tracker. |
| UI chrome | **#10 Liquid Glass** | Translucent, refractive navbar floating over the 3D scene. |
| Free sub-effect | #5 Pond Ripple (inside the liquid only) | Cursor or tap ripples on the broth surface. It reuses the pour shader at no extra pass. It is **not** page-wide. |

Why stop at three: each effect adds GPU cost and attention cost. The audit found the landing page's main content appearing at 4.66 s, against a 2.5 s target, and two WebGL contexts open at once. The sunset and pour effects share **one** renderer and **one** scroll-progress value. Liquid glass is CSS. The net GPU cost is about one scene, not three.

---

## 2. Scoring: all 10 effects

**Criteria and weights**

| Criterion | Weight | What it measures |
|---|---|---|
| Brand / product fit (B) | 25% | Food, warmth, thermal custody, delivery journey |
| 3D realism potential (R) | 20% | How believable it can look as 3D |
| Usability / conversion safety (U) | 20% | Doesn't hide menus, prices or CTAs, and doesn't trap scroll |
| Performance cost on the current stack (P) | 15% | Higher score means cheaper |
| Reuse of existing three.js code (E) | 10% | Builds on the existing scenes |
| Accessibility and fallback ease (A) | 10% | Reduced motion, touch, low-end devices |

**Score** = Σ(weight × score out of 5) × 20

| # | Effect | B | R | U | P | E | A | **Score** | Decision |
|---|---|---|---|---|---|---|---|---|---|
| 7 | Sunset Scroll | 5 | 5 | 4 | 4 | 5 | 4 | **91** | ✅ Primary |
| 4 | Pour Scroll | 5 | 4 | 4 | 3 | 4 | 4 | **82** | ✅ Primary |
| 10 | Liquid Glass | 4 | 3 | 4 | 3 | 3 | 4 | **71** | ✅ UI layer |
| 5 | Pond Ripple | 3 | 3 | 4 | 4 | 4 | 4 | **71** | ✅ Folded into Pour (in the bowl only) |
| 8 | Follow Text | 3 | 1 | 4 | 5 | 1 | 4 | 60 | ⏸ Optional. Not 3D, and it competes with the hero |
| 9 | Book Flip | 4 | 3 | 2 | 3 | 2 | 2 | 57 | ❌ Scroll-trap risk, and it clashes with Sunset Scroll |
| 2 | Silk Page | 2 | 4 | 3 | 2 | 3 | 3 | 56 | ❌ Cloth has nothing to do with food, and it fights the 3D hero |
| 1 | Glass Shatter | 2 | 4 | 2 | 2 | 3 | 3 | 52 | ❌ "Shattered" suggests a broken tamper seal, the opposite of CORSO's promise |
| 6 | Photo Trail | 3 | 1 | 3 | 4 | 1 | 3 | 51 | ❌ The project has no food photos. The prompt forbids inventing images |
| 3 | Flashlight Mode | 1 | 2 | 1 | 4 | 1 | 2 | 35 | ❌ Hides menus and prices, which hurts ordering |

**Hybrid score:** a weighted mean of the three primary layers, (91 × 0.5) + (82 × 0.35) + (71 × 0.15) ≈ **85**, plus a **+3 synergy** for the shared renderer and shared progress value, which gives **≈ 88**.

Bigger hybrids don't pay off:
- Adding Follow Text (4 layers) costs headline legibility over a moving sky and adds about 0 realism, for an estimated net −2.
- Adding Book Flip conflicts with Sunset Scroll for control of the scroll.

---

## 3. Experience design: "Kitchen to Doorstep" (landing page)

One continuous scroll story over a **single sticky WebGL canvas**. The content sections scroll on top of it.

| Scroll | Act | Sky (Sunset) | City | Liquid (Pour) | Content on top |
|---|---|---|---|---|---|
| 0–20% | **1. Golden hour, lunch** | Sun elevation 25°, warm haze | Kitchen hubs glow softly; windows are dark | Signature bowl at rest. The surface ripples under the cursor | Hero H1 and CTAs (left column, never overlapping the bowl) |
| 20–50% | **2. Sunset, dispatch** | Elevation 25° → 2°, Rayleigh scattering up, orange to magenta | Courier pods launch along the arcs; route tubes brighten | Broth level starts rising in a cutaway "Thermal Vault" | "Inspect every dish in 3D" with dish cards |
| 50–85% | **3. Night, in transit** | Elevation 2° → −6°, deep blue, stars fade in | Window emissives and street-light instances turn on; pods leave light trails | The vault is full. A temperature readout sits on the liquid line (e.g. *64.5 °C held*) | "Four evidence twins": the custody chain |
| 85–100% | **4. Arrival** | Night is held | Camera dollies to one doorstep. A drop-zone ring pulses | Liquid settles, ripples calm, a seal "clicks" closed | OTP and proof-of-delivery explainer, final CTA |

**Rules**
- **Truth, not decoration.** On `/orders/[id]`, the pour level is the order's `progress_pct`. The temperature label is `current_temp_c`, and the sky phase follows the ETA. There's no scroll coupling there: it's driven by data.
- On `/restaurants/[slug]` and in the dish inspector, the pour and ripple effects show the **target serving temperature** as the liquid line inside the dish model (cold chain: a blue gel line; hot: broth).
- Text never sits on raw 3D. Each content block gets a contrast scrim whose tint follows the sky phase (section 5).

---

## 4. Technical design (pragmatic, mostly no new dependencies)

### 4.1 Architecture

```
<StoryCanvas/>  (one shared WebGLRenderer, next/dynamic ssr:false, mounted after LCP)
 ├─ SkyLayer        three/examples/jsm/objects/Sky.js   (uniforms: sunPosition, turbidity, rayleigh, mieCoefficient)
 ├─ CityLayer       existing InstancedMesh towers + window emissive InstancedBufferAttribute
 ├─ RouteLayer      existing Bezier tubes + pods (instanced)
 ├─ LiquidLayer     custom ShaderMaterial on a disc or cylinder cap: fill height + waves + ripple ring-buffer (max 8)
 └─ uniforms.uProgress  ← one source of truth (scroll on landing, progress_pct on tracker)
<LiquidGlassNav/>   CSS backdrop-filter + optional SVG feDisplacementMap
<PosterFallback/>   AVIF stills for phases 1/2/3 (LCP element + reduced-motion + no-WebGL)
```

- **Scroll progress:** an IntersectionObserver plus a rAF-throttled read of the scroll position on the story section, smoothed with a critically damped spring. CSS-only parts (scrims, text colour) use native `animation-timeline: view()` where supported, with JS-driven custom properties as the fallback. **No GSAP or Lenis needed.** Add one only if a spike shows a native gap.
- **Sky:** `Sky.js` is already installed (`node_modules/three/examples/jsm/objects/Sky.js`). Use PMREM to bake the sky into an environment map **only at 3 key phases**, then crossfade `scene.environmentIntensity`. Don't re-bake every frame. This gives image-based lighting on food and metal for little cost.
- **Liquid shader:**
  - Fragment: Fresnel-tinted colour, a subsurface-like absorption tint (broth amber or gel cyan), a thin meniscus highlight, and sum-of-sines waves scaled by `uAgitation`.
  - Ripples: a ring buffer `vec4 uRipples[8]` holding (x, y, startTime, strength). Radius = speed × age; amplitude decays exponentially. Inputs come from pointer raycasts against the liquid plane only.
  - Steam: the existing particles, with opacity scaled by `current_temp_c`, so cold dishes don't steam.
- **Day/night city:** one `InstancedBufferAttribute aWindowLit` per tower, with the threshold compared against `uNight` in `onBeforeCompile`. That's a single draw call.
- **Liquid Glass nav:**
  - CSS: `backdrop-filter: blur(14px) saturate(160%)`, a semi-opaque base (`rgba(14,16,22,.55)`), a 1px inner highlight, and noise grain to stop banding.
  - Refraction: an SVG `feDisplacementMap` in browsers that support backdrop SVG filters (Chromium). Elsewhere it falls back to plain blur. Detect support with `CSS.supports`.
  - The fallback is solid at 0.92 opacity when `prefers-reduced-transparency: reduce`.

### 4.2 Performance budget (must hold, measured with Lighthouse mobile)

| Metric | Budget | How |
|---|---|---|
| LCP | ≤ 2.5 s | An AVIF poster of Act 1 is the LCP element. The canvas mounts on `requestIdleCallback` and fades in over the poster |
| Initial JS for `/` | three.js excluded | `next/dynamic` plus IntersectionObserver |
| WebGL contexts | 1 per page | The dish showcase on landing reuses StoryCanvas through a second camera or viewport. It does not open its own renderer |
| Frame time | ≤ 16.7 ms on a mid-range phone | DPR capped at 1.5 on mobile, adaptive DPR from a frame-time EMA. Shadows only on the hero bowl. No `preserveDrawingBuffer` |
| Idle cost | 0 frames when hidden | Pause on `visibilitychange` and when offscreen; render on demand once scroll velocity is ~0 and no ripples are active |

### 4.3 Accessibility and fallbacks

| Condition | Behaviour |
|---|---|
| `prefers-reduced-motion` | 3 static phase posters crossfade at section boundaries. No ripples, no pod motion. The pour level jumps between steps instead of animating |
| No WebGL or context loss | The poster set stays in place, the `webglcontextlost` handler swaps back to posters, and the full story text is still present |
| Touch | Ripples on tap only. No continuous tracking. Normal native scrolling (no scroll hijacking) |
| Keyboard | Scrolling with keys drives the same progress value. The dish viewer gets arrow-key orbit and +/− zoom |
| Screen readers | The canvas is `aria-hidden`. Each act has a visually hidden summary; on the tracker: "Order 64% complete, 64.5 °C held, arriving in 9 minutes" |
| Contrast | Text colour tokens interpolate with the sky phase. Each act's scrim is checked to **WCAG AA ≥ 4.5:1** at its darkest and lightest frame |

---

## 5. Visual tokens per phase

| Token | Act 1 Golden | Act 2 Sunset | Act 3 Night | Act 4 Arrival |
|---|---|---|---|---|
| Sun elevation | 25° | 2° | −6° | −6° |
| Sky turbidity / rayleigh | 6 / 1.2 | 10 / 2.8 | 2 / 0.4 | 2 / 0.4 |
| Key light | `#FFE7C2` 2.4 | `#FF8A4C` 1.6 | `#7AA2FF` 0.5 | `#7AA2FF` 0.5 |
| Ember accent (brand) | `#FF6B2C` | `#FF6B2C` | `#FF6B2C` | `#22D3A6` (success) |
| Scrim | `rgba(8,10,16,.35)` | `rgba(8,10,16,.45)` | `rgba(8,10,16,.55)` | `rgba(8,10,16,.55)` |
| Liquid tint (hot) | amber `#C9772E` | amber | amber, with emissive line | settles, steam on |

Keep the existing CORSO palette (ember `#FF6B2C`, emerald `#22D3A6`, ink `#080A10`) and the existing fonts. The sky changes the light, not the brand.

---

## 6. Acceptance criteria

1. Lighthouse mobile on `/`: **Performance ≥ 90, LCP ≤ 2.5 s, CLS ≤ 0.1, TBT ≤ 200 ms, a11y ≥ 95**.
2. Exactly 1 WebGL context on `/`, and 0 rendered frames while the tab is hidden (checked through `renderer.info.render.frame` in a Playwright test).
3. The pour level on `/orders/[id]` equals `progress_pct` within ±1%. A Playwright test advances the order and asserts the level.
4. Reduced-motion and no-WebGL runs show all story text and CTAs, with no canvas animation.
5. Contrast ≥ 4.5:1 on every text block, in all 4 phases (automated axe pass, one screenshot per phase).
6. Blind check: 5 of 5 viewers identify the hero dish from a list. If not, the dish asset gets upgraded per the audit (glTF + KTX2, or a Spark splat).

---

## 7. Ready-to-paste implementation prompt (built from the frameworks)

> Paste this into Claude Code **after** the current agent's changes are merged.

**Role and capacity (RACE·R, RTF·R, CRISPE·C):** You are a senior three.js graphics engineer and Next.js 16 front-end engineer.

**Context and situation (CARE·C, STAR·S, GUIDE·U):** This is the CORSO repo, which already has vanilla three.js scenes in `src/components/three/*`. Read `docs/design/CORSO_3D_FRONTEND_EFFECT_SELECTION_AND_SPEC.md` (this file) and `docs/audit/CORSO_AUDIT_AND_MASTER_PROMPT.md` first. Read `node_modules/next/dist/docs/` before writing Next.js code. Use Context7 for three.js APIs (`Sky`, `PMREMGenerator`, `ShaderMaterial`, `InstancedBufferAttribute`).

**Task and goal (TAG, APE, PAR):** Build the hybrid described in sections 3–5:
- Sunset Scroll as the world layer
- Pour Scroll as the progress-truth layer
- Liquid Glass as the navbar
- Pond Ripple inside the liquid only

Use one shared renderer. The purpose is a realistic, eye-catching 3D story that is also faster than today's landing page.

**Constraints (CLEAR, FOCUS, RISEN·N):**
- Keep the existing content, routes, palette and fonts.
- No new dependency unless a spike proves the need; if you add one, state its gzipped size.
- No scroll hijacking.
- Don't change any API or data model.
- The pour level must come from real data on the order tracker.

**Questions first (QUEST):** Ask me once, with defaults:
1. Hero dish asset: keep the procedural one or swap in glTF? *(default: keep for now)*
2. Should Act 4 show a real seeded order or a demo animation? *(default: demo, labelled as such)*

**Strategy (GUIDE, RISEN·S, CREATE):**
1. Conceptualize: storyboard the 4 acts as 4 still frames and show them to me.
2. Research: confirm the Sky.js uniforms and PMREM cost.
3. Experiment: spike the liquid shader in isolation, then measure.
4. Analyze: check `renderer.info` and the DevTools performance trace.
5. Transform: integrate StoryCanvas, posters, glass nav and fallbacks.
6. Evaluate: check against section 6.

**Hypotheses (RHODES):** H1: 3 baked PMREM phases with a crossfade look indistinguishable from per-frame baking at under 2 ms/frame. H2: the pour and sky effects in one renderer cost less than today's two contexts. Report the numbers for each.

**Iterate (IDEA):** Make adjustments until every acceptance criterion passes. Show before/after screenshots at 375, 768 and 1440 px for each act.

**Example quality bar (TRACE·E):**
- ✅ "Act 2 sky at 2° elevation, scrim 0.45, H2 contrast 7.1:1, 11.8 ms/frame on Moto G Power profile."
- ❌ "Added a nice sunset."

**Skills to use automatically:**
- Planning and execution: `superpowers:brainstorming`, `superpowers:writing-plans`, `superpowers:executing-plans`, `incremental-implementation`
- Design: `frontend-design:frontend-design`, `high-end-visual-design`, `impeccable`, `design-taste-frontend`, `web-design-guidelines`
- Performance and accessibility: `performance-optimization`, `vercel-react-best-practices`, `accessibility-engineering`
- Testing: `browser-testing-with-devtools`, `playwright-cli`
- Before you claim done: `superpowers:verification-before-completion`

**Finish (RTF·F, STAR·R, SMART):** For each step, report the files changed (with `file:line` links), the commands run and their output, and the metrics against section 6 as PASS or FAIL. Don't commit or push until I approve.

---

## 8. Implementation status (2026-12-09)

| Item | Status | Where |
|---|---|---|
| Sunset Scroll world layer (Sky.js, sky-baked PMREM at 3 phases, night windows, stars) | Shipped | `src/components/three/story/StoryCanvas.tsx`, `story-phases.ts` |
| Pour Scroll (Thermal Vault fill, convection specks, steam, sealing lid) | Shipped | `StoryCanvas.tsx`, `liquid-materials.ts` |
| Pond Ripple inside the liquid only (8-ring buffer, pointer + tap) | Shipped | `liquid-materials.ts` |
| Pour gauge on `/orders/[id]` bound to `progress_pct` and live chamber °C | Shipped (SVG, no extra WebGL context) | `src/components/orders/ThermalPourGauge.tsx` |
| Liquid-glass navbar (Chromium refraction, blur elsewhere, reduced-transparency solid) | Shipped | `Navbar.tsx`, `globals.css` |
| No three.js on initial load; mount after first scroll, only when the story owns the viewport centre | Shipped, enforced by `tests/visual-3d-gates.mjs` | `KitchenToDoorstepStory.tsx` |
| Reduced motion / no WebGL: static sky + all four acts as text | Shipped | `KitchenToDoorstepStory.tsx` |
| Per-act AVIF posters (spec §4.1) | Not done: the CSS sky gradient is used as the fallback instead | — |
| Lighthouse mobile ≥ 90 on `/` with the story | Pending a CI Lighthouse run | `.github/workflows/ci-and-ml-gates.yml` |
| Blind dish-identification check (§6.6) | Not run | — |

Deviations from the spec: the doorstep moved off the camera's sunset axis so it never hides the vault, and the opening sun is 4.5° (not 25°) because higher elevations rendered as pale daylight under ACES.
