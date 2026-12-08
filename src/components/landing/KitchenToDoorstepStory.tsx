"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ChefHat, Flame, MoonStar, ShieldCheck } from "lucide-react";
import {
  FALLBACK_SKY,
  FILL_KEYS,
  SUN_ELEVATION_KEYS,
  STORY_ACTS,
  actIndexForProgress,
  clamp01,
  sampleKeys,
} from "@/components/three/story/story-phases";

const LazyStoryCanvas = dynamic(
  () => import("@/components/three/story/StoryCanvas").then((m) => m.StoryCanvas),
  { ssr: false }
);

type CanvasState = "idle" | "mounting" | "live" | "evicted" | "fallback";

export interface KitchenToDoorstepStoryProps {
  hubColors: string[];
  kitchens: number;
  activeDeliveries: number;
  evidenceNodes: number;
  heroDish: { name: string; modelType: string; targetTempC: number } | null;
}

const ACT_ICONS = [ChefHat, Flame, MoonStar, ShieldCheck];

export function KitchenToDoorstepStory({
  hubColors,
  kitchens,
  activeDeliveries,
  evidenceNodes,
  heroDish,
}: KitchenToDoorstepStoryProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const progressRef = useRef(0);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const [act, setAct] = useState(0);
  const [canvasState, setCanvasState] = useState<CanvasState>("idle");
  const [reducedMotion, setReducedMotion] = useState(false);

  // Scroll progress across the tall section → shared ref + CSS custom properties.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onMq = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onMq);

    let raf = 0;
    const update = () => {
      raf = 0;
      const rect = section.getBoundingClientRect();
      const span = Math.max(1, rect.height - window.innerHeight);
      const p = clamp01(-rect.top / span);
      progressRef.current = p;
      setAct((prev) => {
        const next = actIndexForProgress(p);
        return prev === next ? prev : next;
      });
      const hud = hudRef.current;
      if (hud) {
        hud.style.setProperty("--story-p", p.toFixed(4));
        hud.style.setProperty("--story-fill", sampleKeys(FILL_KEYS, p).toFixed(4));
        const sun = sampleKeys(SUN_ELEVATION_KEYS, p);
        hud.dataset.sun = `${sun >= 0 ? "+" : "−"}${Math.abs(sun).toFixed(1)}°`;
        const sunEl = hud.querySelector<HTMLElement>("[data-sun-label]");
        if (sunEl) sunEl.textContent = `Sun ${hud.dataset.sun}`;
        const fillEl = hud.querySelector<HTMLElement>("[data-fill-label]");
        if (fillEl) fillEl.textContent = `${Math.round(sampleKeys(FILL_KEYS, p) * 100)}%`;
      }
    };
    const onScroll = () => {
      if (raf) return;
      // Skip work while far away, once progress has settled at 0 or 1.
      const r = section.getBoundingClientRect();
      const far = r.top > window.innerHeight * 2 || r.bottom < -window.innerHeight;
      const settled = progressRef.current === 0 || progressRef.current === 1;
      if (far && settled) return;
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      mq.removeEventListener("change", onMq);
    };
  }, []);

  // Mount WebGL only when the story is about to enter the viewport (never on LCP).
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || reducedMotion) return;
    // Three.js must never ship with the initial page load: wait for the first
    // user scroll, then mount once the story is near the viewport.
    let userScrolled = window.scrollY > 40;
    let near = false;
    const tryMount = () => {
      if (!userScrolled || !near) return;
      // Re-check live geometry: the observer flag can be stale after a jump scroll.
      // Only claim the single WebGL slot once the story owns the viewport's
      // centre line, so it never evicts a hero scene the user just opened.
      const r = section.getBoundingClientRect();
      const mid = window.innerHeight * 0.5;
      if (r.top > mid || r.bottom < mid) return;
      setCanvasState((s) => (s === "idle" || s === "evicted" ? "mounting" : s));
    };
    const onFirstScroll = () => {
      if (window.scrollY > 40) {
        userScrolled = true;
        window.removeEventListener("scroll", onFirstScroll);
        // Warm the 3D chunk now so the scene is ready when the story arrives.
        void import("@/components/three/story/StoryCanvas");
        tryMount();
      }
    };
    window.addEventListener("scroll", onFirstScroll, { passive: true });
    const io = new IntersectionObserver(
      (entries) => {
        const e = entries[0];
        if (!e) return;
        near = e.isIntersecting;
        tryMount();
      },
      { rootMargin: "-50% 0px -50% 0px" }
    );
    io.observe(section);
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onFirstScroll);
    };
  }, [reducedMotion]);

  const handleReady = useCallback(() => setCanvasState("live"), []);
  const handleFail = useCallback(() => setCanvasState("fallback"), []);
  const handleEvicted = useCallback(() => setCanvasState("evicted"), []);

  const sky = FALLBACK_SKY[act];
  const showCanvas = !reducedMotion && (canvasState === "mounting" || canvasState === "live");
  const targetTemp = heroDish?.targetTempC ?? 64.5;

  const acts = [
    {
      kicker: STORY_ACTS[0].label,
      title: "Plated, probed and sealed at the pass.",
      body: `Every dish leaves one of ${kitchens} live kitchens at its target core temperature${
        heroDish ? `, like ${heroDish.name} at ${heroDish.targetTempC}°C` : ""
      }.${reducedMotion ? "" : " Move your cursor over the broth: the Thermal Vault is live."}`,
      stat: `${kitchens} kitchens online`,
    },
    {
      kicker: STORY_ACTS[1].label,
      title: "Heat locked in as couriers launch.",
      body: "Courier pods lift off from each kitchen hub. The vault fills as heat is held. On a real order, this level is the order's actual route progress, not an animation.",
      stat: `${activeDeliveries} deliveries in motion`,
    },
    {
      kicker: STORY_ACTS[2].label,
      title: "Every reading, hash-chained.",
      body: "Thermal and gyroscope telemetry stream through the night. Each reading is chained with HMAC-SHA256 into the order's evidence ledger, so a missing or edited record breaks verification.",
      stat: `${evidenceNodes} evidence nodes verified`,
    },
    {
      kicker: STORY_ACTS[3].label,
      title: "Sealed at your door. Proven, not promised.",
      body: "A 6-digit OTP hand-off closes the seal, and proof of delivery joins the chain. Five wrong codes and the order locks.",
      stat: "OTP · seal · PoD",
      cta: true,
    },
  ];

  return (
    <section
      ref={sectionRef}
      aria-label="Kitchen to doorstep: how a CORSO delivery is proven"
      className="relative border-y border-white/10"
      style={{ height: reducedMotion ? "auto" : "420svh" }}
    >
      {/* Sticky stage: sky fallback, WebGL scene, readability scrims, HUD */}
      <div
        className={
          reducedMotion
            ? "relative h-[60svh] overflow-hidden"
            : "sticky top-0 h-[100svh] overflow-hidden"
        }
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 transition-[background] duration-700"
          style={{
            background: `linear-gradient(180deg, ${sky.top} 0%, ${sky.horizon} 62%, #0b0c10 100%)`,
          }}
        />
        {showCanvas && (
          <div
            className="absolute inset-0 transition-opacity duration-700"
            style={{ opacity: canvasState === "live" ? 1 : 0 }}
          >
            <LazyStoryCanvas
              progressRef={progressRef}
              hubColors={hubColors}
              heroModelType={heroDish?.modelType ?? "ramen"}
              onReady={handleReady}
              onFail={handleFail}
              onEvicted={handleEvicted}
            />
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08090c]/80 via-[#08090c]/25 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#08090c] to-transparent"
        />

        {/* HUD: act rail + thermal vault readout */}
        <div ref={hudRef} className="pointer-events-none absolute inset-0" aria-hidden="true">
          <ol className="absolute right-4 top-1/2 -translate-y-1/2 hidden sm:flex flex-col gap-3">
            {STORY_ACTS.map((a, i) => (
              <li key={a.id} className="flex items-center justify-end gap-2">
                <span
                  className={`font-mono-tech text-[10px] uppercase tracking-[0.18em] transition-colors ${
                    i === act ? "text-[#f5f1e8]" : "text-[#f5f1e8]/45"
                  }`}
                >
                  {a.label.split(" · ")[0]}
                </span>
                <span
                  className={`h-2.5 w-2.5 rounded-full border transition-all ${
                    i === act
                      ? "border-[#ff6b2c] bg-[#ff6b2c] scale-125"
                      : i < act
                        ? "border-[#22d3a6] bg-[#22d3a6]/70"
                        : "border-white/40 bg-transparent"
                  }`}
                />
              </li>
            ))}
          </ol>

          <div className="liquid-glass-chip absolute bottom-5 right-4 sm:right-6 w-[min(260px,calc(100%-2rem))] rounded-2xl p-3.5">
            <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-[0.18em] text-[#d2cec2]">
              <span>Thermal Vault</span>
              <span data-sun-label>Sun +4.5°</span>
            </div>
            <div className="mt-2 flex items-end gap-3">
              <div className="relative h-12 w-7 overflow-hidden rounded-md border border-white/25 bg-black/40">
                <div
                  className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#7a3510] to-[#e08a3c]"
                  style={{ height: "calc(var(--story-fill, 0.18) * 100%)" }}
                />
              </div>
              <div>
                <div className="font-mono-tech text-xl font-bold text-[#f5f1e8]">
                  {targetTemp}°C
                </div>
                <div className="text-[11px] text-[#d2cec2]">
                  target held · <span data-fill-label>18%</span> full
                </div>
              </div>
            </div>
            <div className="mt-2 text-[10px] text-[#b7b3a8]">Illustrative journey · live orders use real telemetry</div>
          </div>
        </div>
      </div>

      {/* Scrolling narrative (in normal flow, overlaid on the sticky stage) */}
      <div className={reducedMotion ? "relative" : "relative -mt-[100svh]"}>
        {acts.map((a, i) => {
          const Icon = ACT_ICONS[i];
          return (
            <article
              key={a.kicker}
              className={`flex items-center ${reducedMotion ? "py-10" : "min-h-[105svh]"}`}
            >
              <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
                <div className="story-card max-w-md rounded-2xl p-6 sm:p-7">
                  <div className="flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#ffb08a]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>
                      Act {i + 1} · {a.kicker}
                    </span>
                  </div>
                  <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold leading-tight text-[#f5f1e8]">
                    {a.title}
                  </h2>
                  <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#e4e0d6]">{a.body}</p>
                  <div className="mt-4 inline-flex rounded-full border border-[#22d3a6]/45 bg-[#0e1517]/80 px-3 py-1 font-mono-tech text-[11px] text-[#5eead4]">
                    {a.stat}
                  </div>
                  {a.cta && (
                    <div className="mt-5 flex flex-wrap gap-3">
                      <Link
                        href="/explore"
                        prefetch={false}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#ff6b2c] px-5 py-3 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[44px]"
                      >
                        Explore 3D Kitchens <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      <Link
                        href="/auth"
                        prefetch={false}
                        className="inline-flex items-center rounded-xl border border-[#22d3a6]/50 bg-[#0e1517]/85 px-5 py-3 text-sm font-semibold text-[#5eead4] hover:bg-[#22d3a6]/15 min-h-[44px]"
                      >
                        Launch Demo Sandbox
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
