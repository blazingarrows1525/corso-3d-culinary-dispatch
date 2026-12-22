"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  QUALITY_EVENT,
  acquireWebGLSlot,
  createViewportPauseController,
  getGpuTier,
  prefersReducedMotion,
} from "@/lib/gpu-runtime";
import { newYorkHour, newYorkHourToDate, toLocal, type CityRoute } from "@/lib/city/geo";
import { thermalCss } from "@/lib/thermal";
import type { CityCamera, CityPin, CityScene } from "./CityScene";
import { useCityNow } from "./useCityNow";

export interface CityMapProps {
  pins: CityPin[];
  /** Ride from and to; omit for a plain city view. */
  from?: [number, number];
  to?: [number, number];
  /** Temperature at a fraction of the ride; colours the route and the courier tag. */
  tempAt?: (t: number) => number;
  progress?: number;
  camera?: CityCamera;
  onCameraReleased?: () => void;
  onRoute?: (route: CityRoute) => void;
  /** 0-1 scroll position; switches the camera to the scripted journey. */
  journey?: number;
  label: string;
  description: string;
  controls?: boolean;
  courierTag?: boolean;
  radius?: number;
  className?: string;
  fallback?: React.ReactNode;
}

function clock(h: number) {
  const m = Math.round(((h % 24) + 24) % 24 * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Real Lower Manhattan in 3D, lit by New York's own sun and weather. */
export function CityMap({
  pins,
  from,
  to,
  tempAt,
  progress = 0,
  camera = "overview",
  onCameraReleased,
  onRoute,
  journey,
  label,
  description,
  controls = true,
  courierTag = true,
  radius,
  className = "",
  fallback,
}: CityMapProps) {
  const uid = useId();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CityScene | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "live" | "off">("idle");
  const [near, setNear] = useState(false);
  const [hour, setHour] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const now = useCityNow();

  const live = useRef({ tempAt, progress, camera, journey, onCameraReleased, onRoute, pins, courierTag });
  useEffect(() => {
    live.current = { tempAt, progress, camera, journey, onCameraReleased, onRoute, pins, courierTag };
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const io = new IntersectionObserver(([e]) => setNear(Boolean(e?.isIntersecting)), {
      rootMargin: "35% 0px",
    });
    io.observe(host);
    const again = () => setRevision((v) => v + 1);
    window.addEventListener(QUALITY_EVENT, again);
    return () => {
      io.disconnect();
      window.removeEventListener(QUALITY_EVENT, again);
    };
  }, []);

  const fromKey = from?.join(",");
  const toKey = to?.join(",");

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
    const release = acquireWebGLSlot(`city-${uid}`, () => {
      cleanup();
      cleanup = () => {};
      if (!cancelled) setState("idle");
    });

    import("./CityScene")
      .then(async ({ CityScene }) => {
        if (cancelled) return;
        const pts = [...(from ? [from] : []), ...(to ? [to] : []), ...(from ? [] : live.current.pins.map((p) => [p.lat, p.lng] as [number, number]))].map((p) => toLocal(p[0], p[1]));
        const focus = {
          x: pts.reduce((s, p) => s + p.x, 0) / Math.max(1, pts.length),
          y: pts.reduce((s, p) => s + p.y, 0) / Math.max(1, pts.length),
        };
        const reach = Math.max(0, ...pts.map((p) => Math.hypot(p.x - focus.x, p.y - focus.y)));
        const scene = new CityScene(host, {
          tier,
          still: prefersReducedMotion(),
          focus,
          radius: radius ?? (tier === "low" ? reach + 520 : 4000),
          onLost: () => setState("off"),
          onFrameProgress: ({ t }) => {
            const f = live.current.tempAt;
            if (f && live.current.courierTag) {
              const c = f(t);
              scene.setCourierLabel(`${c.toFixed(1)} °C`, thermalCss(c));
            }
          },
        });
        cleanup = () => {
          sceneRef.current = null;
          scene.dispose();
        };
        await scene.load();
        if (cancelled) return;
        scene.setPins(live.current.pins);
        if (from && to) {
          const route = scene.setRoute(from, to, live.current.tempAt ?? (() => 60));
          if (route) live.current.onRoute?.(route);
        }
        scene.setProgress(live.current.progress);
        if (live.current.journey !== undefined) scene.setJourney(live.current.journey);
        else scene.setCamera(live.current.camera, () => live.current.onCameraReleased?.());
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
        setState("live");
        if (vp.isActive()) scene.run();
      })
      .catch(() => {
        cleanup();
        cleanup = () => {};
        if (!cancelled) setState("off");
      });

    return () => {
      cancelled = true;
      cleanup();
      release();
    };
    // Endpoints are compared by value; live props flow through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, fromKey, toKey, radius, revision, uid]);

  useEffect(() => {
    if (state !== "live") return;
    const apply = () =>
      sceneRef.current?.setEnvironment(
        hour === null ? new Date() : newYorkHourToDate(hour),
        now ?? { rainMm: 0, snowCm: 0, cloudPct: 25, windDeg: 270 }
      );
    apply();
    if (hour !== null) return;
    const id = window.setInterval(apply, 120_000);
    return () => window.clearInterval(id);
  }, [state, hour, now]);

  useEffect(() => {
    sceneRef.current?.setProgress(progress);
  }, [progress]);
  useEffect(() => {
    if (journey !== undefined) sceneRef.current?.setJourney(journey);
  }, [journey]);
  useEffect(() => {
    if (journey === undefined) sceneRef.current?.setCamera(camera, () => live.current.onCameraReleased?.());
    // `journey` only decides which camera owns the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const s = sceneRef.current;
    if (!s || journey !== undefined) return;
    const act: Record<string, () => void> = {
      ArrowLeft: () => s.orbit(0.12, 0),
      ArrowRight: () => s.orbit(-0.12, 0),
      ArrowUp: () => s.orbit(0, -0.08),
      ArrowDown: () => s.orbit(0, 0.08),
      "+": () => s.zoom(0.85),
      "=": () => s.zoom(0.85),
      "-": () => s.zoom(1.18),
      "0": () => s.setCamera("overview"),
    };
    if (act[e.key]) {
      e.preventDefault();
      act[e.key]();
    }
  };

  const shownHour = hour ?? newYorkHour();

  return (
    <div className={`city-map ${className}`} data-state={state}>
      <div
        ref={hostRef}
        className="city-host"
        role="region"
        aria-label={label}
        aria-describedby={`${uid}-d`}
        tabIndex={journey === undefined ? 0 : -1}
        onKeyDown={onKeyDown}
      >
        {state !== "live" && (
          <div className="city-fallback">
            {fallback}
            {state === "loading" && <span className="city-loading">Loading 15,021 real buildings</span>}
            {state === "off" && !fallback && (
              <span className="city-loading">3D view is off on this device. The ride details are listed alongside.</span>
            )}
          </div>
        )}
      </div>
      <p id={`${uid}-d`} className="sr-only">
        {description} Drag, or use the arrow keys to turn, plus and minus to zoom, and zero to reset.
      </p>
      {controls && state === "live" && (
        <div className="city-controls">
          <label className="city-time">
            <span>{hour === null ? `New York now, ${clock(shownHour)}` : clock(shownHour)}</span>
            <input
              type="range"
              min={0}
              max={24}
              step={0.25}
              value={shownHour}
              aria-label="Time of day in New York"
              aria-valuetext={clock(shownHour)}
              onChange={(e) => setHour(Number(e.target.value))}
            />
            {hour !== null && (
              <button type="button" onClick={() => setHour(null)}>
                Back to live
              </button>
            )}
          </label>
          {journey === undefined && (
            <span className="city-zoom">
              <button type="button" aria-label="Zoom in" onClick={() => sceneRef.current?.zoom(0.75)}>
                <Plus aria-hidden="true" />
              </button>
              <button type="button" aria-label="Zoom out" onClick={() => sceneRef.current?.zoom(1.33)}>
                <Minus aria-hidden="true" />
              </button>
            </span>
          )}
        </div>
      )}
      <p className="city-credit">
        Buildings and parks: NYC Open Data. Streets:{" "}
        <a href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">
          © OpenStreetMap
        </a>
        . Weather:{" "}
        <a href="https://open-meteo.com/" rel="noreferrer" target="_blank">
          Open-Meteo
        </a>
      </p>
    </div>
  );
}
