"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  QUALITY_EVENT,
  acquireWebGLSlot,
  createViewportPauseController,
  getGpuTier,
  prefersReducedMotion,
} from "@/lib/gpu-runtime";
import { thermalCss } from "@/lib/thermal";
import type { PhotoLensRenderer, PhotoLensState } from "./photo-lens-gl";

export interface PhotoLensProps {
  /** Photo drawn into the canvas; the matching `<img>` is passed as children. */
  photoUrl: string;
  photoUrlLarge?: string;
  mapUrl: string;
  label: string;
  serveC: number;
  ambientC?: number;
  focal?: [number, number];
  /** "ready" starts once the page is idle and the stage is on screen; "hover" waits for the pointer. */
  start?: "ready" | "hover";
  lens?: boolean;
  lensRadius?: number;
  thermalAll?: boolean;
  split?: number | null;
  serveBC?: number;
  relief?: number;
  steam?: number;
  light?: number;
  zoom?: number;
  /** Resting lens position when nobody is pointing, 0-1 with y up. */
  rest?: [number, number];
  drift?: boolean;
  readout?: boolean;
  /** Called with the temperature under the lens on every frame. */
  onReading?: (tempC: number) => void;
  /** Cards already have a button, so their photo stays out of the tab order. */
  focusable?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** A food photograph with depth, movable light, steam and a thermal-camera lens. */
export function PhotoLens({
  photoUrl,
  photoUrlLarge,
  mapUrl,
  label,
  serveC,
  ambientC = 20,
  focal = [0.5, 0.5],
  start = "ready",
  lens = true,
  lensRadius = 0.2,
  thermalAll = false,
  split = null,
  serveBC,
  relief = 0.036,
  steam,
  light = 0.8,
  zoom,
  rest = [0.5, 0.5],
  drift = false,
  readout = true,
  onReading,
  focusable = true,
  className = "",
  children,
}: PhotoLensProps) {
  const uid = useId();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const glRef = useRef<PhotoLensRenderer | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: rest[0],
    y: rest[1],
    active: false,
  });
  const [armed, setArmed] = useState(false);
  const [live, setLive] = useState(false);
  const [spoken, setSpoken] = useState("");
  const hot = serveC >= 45;

  const target: PhotoLensState = {
    lens: rest,
    lensRadius,
    lensOn: lens && !thermalAll,
    thermalAll,
    serveC,
    ambientC,
    split,
    serveBC: serveBC ?? serveC,
    light,
    steam: steam ?? (hot ? 1.15 : 0),
    relief,
  };
  const targetRef = useRef(target);
  const onReadingRef = useRef(onReading);

  // Push prop changes into the running renderer without rebuilding it.
  useEffect(() => {
    targetRef.current = target;
    onReadingRef.current = onReading;
    const r = glRef.current;
    if (r) {
      Object.assign(r.state, target, { lens: r.state.lens });
      if (prefersReducedMotion()) r.settle();
    }
  });

  // Arm when idle and visible, or on first pointer/keyboard contact.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || armed) return;
    const arm = () => {
      if (getGpuTier() !== "none") setArmed(true);
    };
    if (start === "hover") {
      const force = () => setArmed(getGpuTier() !== "none");
      host.addEventListener("pointerenter", force, { once: true });
      host.addEventListener("focusin", force, { once: true });
      return () => {
        host.removeEventListener("pointerenter", force);
        host.removeEventListener("focusin", force);
      };
    }
    let idle = 0;
    let timer = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        const go = () => {
          timer = window.setTimeout(() => {
            if ("requestIdleCallback" in window) {
              idle = window.requestIdleCallback(arm, { timeout: 1500 });
            } else arm();
          }, 500);
        };
        if (document.readyState === "complete") go();
        else window.addEventListener("load", go, { once: true });
      },
      { threshold: 0.2 }
    );
    io.observe(host);
    return () => {
      io.disconnect();
      window.clearTimeout(timer);
      if (idle && "cancelIdleCallback" in window) window.cancelIdleCallback(idle);
    };
  }, [armed, start]);

  useEffect(() => {
    const reset = () => {
      setArmed(false);
      setLive(false);
    };
    window.addEventListener(QUALITY_EVENT, reset);
    return () => window.removeEventListener(QUALITY_EVENT, reset);
  }, []);

  const placeChip = useCallback(() => {
    const r = glRef.current;
    const chip = chipRef.current;
    if (!r) return;
    const { x, y } = { x: r.state.lens[0], y: r.state.lens[1] };
    const s = targetRef.current;
    const serve = s.split !== null && x > s.split ? s.serveBC : s.serveC;
    const t = r.temperatureAt(x, y, serve);
    onReadingRef.current?.(t);
    if (!chip) return;
    chip.textContent = `${t.toFixed(1)} °C`;
    chip.style.setProperty("--chip", thermalCss(t));
    chip.style.transform = `translate3d(${(x * r.canvas.clientWidth).toFixed(1)}px, ${(
      (1 - y) *
      r.canvas.clientHeight
    ).toFixed(1)}px, 0)`;
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!armed || !host) return;
    let cancelled = false;
    let cleanup = () => {};
    const canvas = document.createElement("canvas");
    canvas.className = "photo-lens-canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvasRef.current = canvas;
    const still = prefersReducedMotion();

    const release = acquireWebGLSlot(`photo-${uid}`, () => setArmed(false));
    host.appendChild(canvas);

    const url =
      photoUrlLarge && host.clientWidth * Math.min(2, window.devicePixelRatio) > 1000
        ? photoUrlLarge
        : photoUrl;

    import("./photo-lens-gl")
      .then((m) =>
        m.PhotoLensRenderer.create(
          canvas,
          { photoUrl: url, mapUrl, focal, tier: getGpuTier(), zoom, still, onLost: () => setArmed(false) },
          { ...targetRef.current }
        )
      )
      .then((r) => {
        if (cancelled) {
          r.dispose();
          return;
        }
        glRef.current = r;
        setLive(true);
        if (still) {
          r.settle();
          placeChip();
          const ro = new ResizeObserver(() => {
            r.resize();
            r.settle();
            placeChip();
          });
          ro.observe(host);
          cleanup = () => {
            ro.disconnect();
            r.dispose();
          };
          return;
        }
        const vp = createViewportPauseController(host, (on) => {
          if (on) {
            r.run();
            loop();
          } else {
            r.stop();
            cancelAnimationFrame(raf);
          }
        });
        let raf = 0;
        const t0 = performance.now();
        const loop = () => {
          cancelAnimationFrame(raf);
          const step = (now: number) => {
            const p = pointerRef.current;
            if (p.active) r.state.lens = [p.x, p.y];
            else if (drift) {
              const a = (now - t0) / 1000;
              r.state.lens = [
                rest[0] + Math.sin(a * 0.42) * 0.11,
                rest[1] + Math.sin(a * 0.67 + 0.8) * 0.07,
              ];
            } else r.state.lens = [rest[0], rest[1]];
            placeChip();
            raf = requestAnimationFrame(step);
          };
          raf = requestAnimationFrame(step);
        };
        const ro = new ResizeObserver(() => r.resize());
        ro.observe(host);
        if (vp.isActive()) {
          r.run();
          loop();
        }
        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          vp.dispose();
          r.dispose();
        };
      })
      .catch(() => {
        // The photograph underneath is the fallback.
        if (!cancelled) setArmed(false);
      });

    return () => {
      cancelled = true;
      cleanup();
      glRef.current = null;
      setLive(false);
      canvas.remove();
      release();
    };
    // Renderer identity depends only on the assets; everything else flows through targetRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armed, photoUrl, mapUrl]);

  const point = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    pointerRef.current = {
      x: (e.clientX - box.left) / box.width,
      y: 1 - (e.clientY - box.top) / box.height,
      active: true,
    };
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 0.05;
    const p = pointerRef.current;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const d = move[e.key];
    if (!d) return;
    e.preventDefault();
    p.active = true;
    p.x = Math.min(0.96, Math.max(0.04, p.x + d[0]));
    p.y = Math.min(0.96, Math.max(0.04, p.y + d[1]));
    const r = glRef.current;
    if (r) {
      r.state.lens = [p.x, p.y];
      if (prefersReducedMotion()) {
        r.settle();
        placeChip();
      }
      setSpoken(`${r.temperatureAt(p.x, p.y).toFixed(1)} degrees Celsius under the lens`);
    }
  };

  return (
    <div
      ref={hostRef}
      className={`photo-lens ${className}`}
      data-live={live ? "true" : "false"}
      role="group"
      aria-label={label}
      aria-describedby={`${uid}-d`}
      tabIndex={focusable ? 0 : undefined}
      onPointerMove={point}
      onPointerDown={point}
      onPointerLeave={() => (pointerRef.current.active = false)}
      onKeyDown={onKeyDown}
    >
      {children}
      {readout && (
        <span
          ref={chipRef}
          aria-hidden="true"
          className="photo-lens-chip"
          data-on={live && (lens || thermalAll) ? "true" : "false"}
        />
      )}
      <span id={`${uid}-d`} className="sr-only">
        Modelled heat view. Served at {serveC.toFixed(1)} °C. Use the arrow keys to move the lens.
      </span>
      <span className="sr-only" aria-live="polite">
        {spoken}
      </span>
    </div>
  );
}
