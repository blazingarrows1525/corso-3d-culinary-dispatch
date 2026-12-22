"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  QUALITY_EVENT,
  acquireWebGLSlot,
  createViewportPauseController,
  getGpuTier,
  prefersReducedMotion,
} from "@/lib/gpu-runtime";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { MenuItem } from "@/lib/types";
import type { CounterScene, CounterStatus, IngredientId } from "./CounterScene";

const INGREDIENTS: Array<{ id: IngredientId; name: string; note: string; dishes: string[] }> = [
  { id: "onion", name: "Yellow onion", note: "Cooked down with bourbon until it is jam.", dishes: ["item-burger-wagyu"] },
  { id: "lemon", name: "Lemon", note: "Whipped into tahini to carry the smoke.", dishes: ["item-verde-miso"] },
  { id: "lime", name: "Lime", note: "Pressed cold, minutes before the lid goes on.", dishes: ["item-verde-tonic"] },
  { id: "ginger", name: "Ginger", note: "The blossom goes in the fizz, the root in the tonic.", dishes: ["item-kuro-yuzu-soda", "item-verde-tonic"] },
  { id: "pomegranate", name: "Pomegranate", note: "Seeded by hand and added last so it stays sharp.", dishes: ["item-verde-miso"] },
  { id: "avocado", name: "Avocado", note: "The soft centre of the truffle roll.", dishes: ["item-sushi-truffle"] },
  { id: "bun", name: "Brioche bun", note: "Cultured butter dough, toasted on the cut side.", dishes: ["item-burger-wagyu", "item-burger-hot-chicken"] },
];

/** Scanned ingredients on a steel counter, path traced where the browser supports it. */
export function IngredientCounter({ dishes }: { dishes: MenuItem[] }) {
  const uid = useId();
  const { setInspectedDish } = useCorso();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CounterScene | null>(null);
  const [near, setNear] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "live" | "off">("idle");
  const [traced, setTraced] = useState(false);
  const [status, setStatus] = useState<CounterStatus | null>(null);
  const [picked, setPicked] = useState<IngredientId | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const io = new IntersectionObserver(([e]) => setNear(Boolean(e?.isIntersecting)), { rootMargin: "25% 0px" });
    io.observe(host);
    const again = () => setRevision((v) => v + 1);
    window.addEventListener(QUALITY_EVENT, again);
    return () => {
      io.disconnect();
      window.removeEventListener(QUALITY_EVENT, again);
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!near || !host) return;
    const tier = getGpuTier();
    if (tier === "none") {
      setState("off");
      return;
    }
    let cancelled = false;
    let cleanup = () => {};
    setState("loading");
    const release = acquireWebGLSlot(`counter-${uid}`, () => {
      cleanup();
      cleanup = () => {};
      if (!cancelled) setState("idle");
    });
    import("./CounterScene")
      .then(({ CounterScene }) =>
        cancelled
          ? null
          : CounterScene.create(host, {
              tier,
              still: prefersReducedMotion(),
              onStatus: setStatus,
              onPick: (id) => setPicked(id),
            })
      )
      .then((scene) => {
        if (!scene) return;
        if (cancelled) {
          scene.dispose();
          return;
        }
        const vp = createViewportPauseController(host, (on) => (on ? scene.run() : scene.stop()));
        const ro = new ResizeObserver(() => scene.resize());
        ro.observe(host);
        cleanup = () => {
          sceneRef.current = null;
          vp.dispose();
          ro.disconnect();
          scene.dispose();
        };
        sceneRef.current = scene;
        setTraced(scene.traced);
        setState("live");
        scene.run();
      })
      .catch(() => {
        if (!cancelled) setState("off");
      });
    return () => {
      cancelled = true;
      cleanup();
      release();
    };
  }, [near, revision, uid]);

  const firstPick = useRef(true);
  useEffect(() => {
    if (firstPick.current) {
      firstPick.current = false;
      return;
    }
    sceneRef.current?.focus(picked);
  }, [picked]);

  const current = INGREDIENTS.find((i) => i.id === picked);
  const used = current ? dishes.filter((d) => current.dishes.includes(d.id)) : [];

  return (
    <div className="counter" data-state={state}>
      <div
        ref={hostRef}
        className="counter-host"
        role="region"
        aria-label="Ingredients on a steel counter, in 3D"
        aria-describedby={`${uid}-d`}
        tabIndex={0}
        onKeyDown={(e) => {
          const act: Record<string, () => void> = {
            ArrowLeft: () => sceneRef.current?.orbit(0.14, 0),
            ArrowRight: () => sceneRef.current?.orbit(-0.14, 0),
            ArrowUp: () => sceneRef.current?.orbit(0, -0.1),
            ArrowDown: () => sceneRef.current?.orbit(0, 0.1),
            "0": () => setPicked(null),
          };
          if (act[e.key]) {
            e.preventDefault();
            act[e.key]();
          }
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/scans/counter-still.webp" alt="" width={1600} height={900} loading="lazy" decoding="async" className="counter-still" />
      </div>
      <p id={`${uid}-d`} className="sr-only">
        Photogrammetry scans of onions, lemons, limes, ginger, pomegranate, avocado and brioche buns. Drag or use the
        arrow keys to look around. Choose an ingredient from the list to see where it is used.
      </p>
      <div className="counter-panel">
        <ul className="counter-list" aria-label="Ingredients">
          {INGREDIENTS.map((i) => (
            <li key={i.id}>
              <button type="button" aria-pressed={picked === i.id} onClick={() => setPicked(picked === i.id ? null : i.id)}>
                {i.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="counter-detail" aria-live="polite">
          {current ? (
            <>
              <p>{current.note}</p>
              <ul>
                {used.map((d) => (
                  <li key={d.id}>
                    <button type="button" onClick={() => setInspectedDish(d)}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/food/${d.id}-320.webp`} alt="" width={56} height={56} loading="lazy" />
                      <span>{d.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>Pick one to see which dishes it ends up in.</p>
          )}
        </div>
        {state === "live" && traced && status && (
          <p className="counter-status">
            {status.mode === "raster" && "Preparing ray tracing"}
            {status.mode === "tracing" && `Ray tracing on your GPU, ${status.samples} light samples per pixel`}
            {status.mode === "done" && `Ray traced on your GPU, ${status.samples} light samples per pixel`}
          </p>
        )}
      </div>
    </div>
  );
}
