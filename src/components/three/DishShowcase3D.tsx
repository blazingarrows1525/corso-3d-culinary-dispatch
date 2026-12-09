"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Dish3DConfig, Model3DType } from "@/lib/types";
import {
  acquireWebGLSlot,
  attachStudioEnvironment,
  bindAccessibleOrbitControls,
  createContactShadowMesh,
  createSafeRenderer,
  createViewportPauseController,
  disposeObject3D,
  disposeSafeRenderer,
  getDishModelGlbUrl,
  getDishPosterUrl,
} from "./webgl-utils";

interface DishShowcase3DProps {
  modelType: Model3DType;
  config?: Partial<Dish3DConfig>;
  targetTempC: number;
  exploded?: boolean;
  showThermalAura?: boolean;
  autoSpin?: boolean;
  wireframeXray?: boolean;
  heightClass?: string;
  compact?: boolean;
  dishName?: string;
}

interface ParsedLayer {
  index: number;
  baseY: number;
  object: THREE.Object3D;
}

export function DishShowcase3D({
  modelType,
  config,
  targetTempC,
  exploded = false,
  showThermalAura = true,
  autoSpin = false,
  wireframeXray = false,
  heightClass = "h-[340px]",
  compact = false,
  dishName,
}: DishShowcase3DProps) {
  const uid = useId();
  const descId = `dish-3d-desc-${uid}`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const explodedRef = useRef(exploded);
  const auraRef = useRef(showThermalAura);
  const spinRef = useRef(autoSpin);
  const xrayRef = useRef(wireframeXray);
  const requestRenderRef = useRef<(() => void) | null>(null);

  const [webglFailed, setWebglFailed] = useState(false);
  const [evicted, setEvicted] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [mountRevision, setMountRevision] = useState(0);

  const posterUrl = getDishPosterUrl(modelType);

  useEffect(() => {
    explodedRef.current = exploded;
    auraRef.current = showThermalAura;
    spinRef.current = autoSpin;
    xrayRef.current = wireframeXray;
    requestRenderRef.current?.();
  }, [exploded, showThermalAura, autoSpin, wireframeXray]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || evicted) return;

    let cancelled = false;
    setModelReady(false);
    setWebglFailed(false);

    const slotRelease = acquireWebGLSlot(`dish-${uid}`, () => {
      if (!cancelled) setEvicted(true);
    });

    const renderer = createSafeRenderer(container, {
      alpha: true,
      onContextLost: () => {
        if (!cancelled) setWebglFailed(true);
      },
      onContextRestored: () => {
        if (!cancelled) setMountRevision((v) => v + 1);
      },
    });
    if (!renderer) {
      slotRelease();
      setWebglFailed(true);
      return;
    }

    const scene = new THREE.Scene();
    const disposeEnv = attachStudioEnvironment(renderer, scene, 0.92);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    const initialPos =
      modelType === "pizza"
        ? new THREE.Vector3(0.25, 2.55, 3.55)
        : modelType === "beverage"
          ? new THREE.Vector3(0.4, 2.3, 4.1)
          : new THREE.Vector3(0.45, 2.25, 3.85);
    const initialTarget = new THREE.Vector3(0, 0.12, 0);
    camera.position.copy(initialPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 1.9;
    controls.maxDistance = 6.8;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.target.copy(initialTarget);
    controls.update();

    // Studio key/rim lighting synced with build-food-glb posters
    const key = new THREE.DirectionalLight(0xfff4e2, 1.95);
    key.position.set(4, 6, 4);
    scene.add(key);

    const rimWarm = new THREE.PointLight(
      new THREE.Color(config?.accentColor || "#ff6b2c"),
      10,
      16
    );
    rimWarm.position.set(-2.8, 2.0, -2.2);
    scene.add(rimWarm);

    const rimCool = new THREE.PointLight(0x22d3a6, 8, 16);
    rimCool.position.set(2.8, 1.6, -2.4);
    scene.add(rimCool);

    // Pedestal + contact shadow (no expensive runtime shadowMap)
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.52, 1.62, 0.06, 48),
      new THREE.MeshStandardMaterial({ color: 0x10131b, roughness: 0.65, metalness: 0.25 })
    );
    pedestal.position.y = -0.62;
    scene.add(pedestal);

    const accentRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(config?.accentColor || "#ff6b2c"),
      transparent: true,
      opacity: 0.72,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.015, 10, 64), accentRingMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.58;
    scene.add(ring);

    const shadowPlane = createContactShadowMesh(2.6, -0.575);
    scene.add(shadowPlane);

    const auraColor = targetTempC >= 30 ? 0xff6b2c : 0x38bdf8;
    const thermalRingMat = new THREE.MeshBasicMaterial({
      color: auraColor,
      transparent: true,
      opacity: auraRef.current ? 0.55 : 0,
    });
    const thermalRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.38, 0.018, 10, 64),
      thermalRingMat
    );
    thermalRing.rotation.x = Math.PI / 2;
    thermalRing.position.y = -0.52;
    scene.add(thermalRing);

    const dishRoot = new THREE.Group();
    dishRoot.rotation.y = -0.35;
    scene.add(dishRoot);

    const parsedLayers: ParsedLayer[] = [];
    const trackedMaterials: THREE.MeshStandardMaterial[] = [];

    const loader = new GLTFLoader();
    loader.loadAsync(getDishModelGlbUrl(modelType)).then(
      (gltf) => {
        if (cancelled) {
          disposeObject3D(gltf.scene);
          return;
        }
        const loadedScene = gltf.scene;
        loadedScene.traverse((obj) => {
          const match = obj.name.match(/^layer_(\d+)_/);
          if (match) {
            parsedLayers.push({
              index: Number(match[1]),
              baseY: obj.position.y,
              object: obj,
            });
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const mats = Array.isArray(mesh.material)
              ? mesh.material
              : [mesh.material];
            for (const m of mats) {
              if (m && "wireframe" in m) {
                trackedMaterials.push(m as THREE.MeshStandardMaterial);
              }
            }
          }
        });
        dishRoot.add(loadedScene);
        setModelReady(true);
        scheduleTick();
      },
      () => {
        if (!cancelled) {
          setWebglFailed(true);
        }
      }
    );

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let isRunning = false;
    let viewportActive = true;
    let explodeT = explodedRef.current ? 1 : 0;
    let xrayApplied = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let dirtyFrames = 4;

    const pauseCtrl = createViewportPauseController(container, (active) => {
      viewportActive = active;
      if (active) {
        dirtyFrames = Math.max(dirtyFrames, 2);
        scheduleTick();
      } else {
        stopTick();
      }
    });
    viewportActive = pauseCtrl.isActive();

    function stopTick() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      isRunning = false;
    }

    function scheduleTick() {
      if (cancelled || !viewportActive || isRunning) return;
      lastTime = performance.now();
      isRunning = true;
      rafId = requestAnimationFrame(tick);
    }

    requestRenderRef.current = () => {
      dirtyFrames = Math.max(dirtyFrames, 12);
      scheduleTick();
    };

    const handleControlChange = () => {
      dirtyFrames = Math.max(dirtyFrames, 6);
      scheduleTick();
    };
    controls.addEventListener("change", handleControlChange);

    const unbindKeys = bindAccessibleOrbitControls(
      container,
      camera,
      controls,
      initialPos,
      initialTarget,
      () => {
        dirtyFrames = Math.max(dirtyFrames, 6);
        scheduleTick();
      }
    );

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      dirtyFrames = Math.max(dirtyFrames, 2);
      scheduleTick();
    });
    ro.observe(container);

    const tick = (now: number) => {
      rafId = 0;
      isRunning = false;
      if (cancelled || !viewportActive) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const targetExplode = explodedRef.current ? 1 : 0;
      const explodeDelta = Math.abs(targetExplode - explodeT);
      if (explodeDelta > 0.002) {
        explodeT += (targetExplode - explodeT) * Math.min(1, dt * 8);
      } else {
        explodeT = targetExplode;
      }

      for (const layer of parsedLayers) {
        layer.object.position.y = layer.baseY + explodeT * layer.index * 0.42;
      }

      const wantXray = xrayRef.current;
      if (wantXray !== xrayApplied) {
        xrayApplied = wantXray;
        for (const m of trackedMaterials) {
          m.wireframe = wantXray;
        }
      }

      const shouldSpin = spinRef.current && !prefersReducedMotion;
      if (shouldSpin) {
        dishRoot.rotation.y += dt * 0.42;
      }

      thermalRingMat.opacity = auraRef.current
        ? shouldSpin
          ? 0.45 + Math.sin(elapsed * 2.5) * 0.14
          : 0.52
        : 0;
      thermalRing.scale.setScalar(
        auraRef.current ? 1 + (shouldSpin ? Math.sin(elapsed * 2) * 0.03 : 0) : 0.9
      );

      const controlsChanged = controls.update();
      renderer.render(scene, camera);

      if (dirtyFrames > 0) dirtyFrames -= 1;

      const needsAnotherFrame =
        shouldSpin || explodeDelta > 0.002 || controlsChanged || dirtyFrames > 0;
      if (needsAnotherFrame) {
        scheduleTick();
      }
    };

    scheduleTick();

    return () => {
      cancelled = true;
      stopTick();
      requestRenderRef.current = null;
      controls.removeEventListener("change", handleControlChange);
      unbindKeys();
      pauseCtrl.dispose();
      ro.disconnect();
      controls.dispose();
      disposeEnv();
      disposeObject3D(scene);
      disposeSafeRenderer(renderer);
      slotRelease();
    };
  }, [uid, modelType, targetTempC, config?.accentColor, evicted, mountRevision]);

  const layerSummary = config?.explodedLayers?.length
    ? config.explodedLayers.join(", ")
    : `${modelType} culinary assembly`;

  return (
    <div
      className={`${heightClass} w-full relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b0e16]`}
    >
      <p id={descId} className="sr-only">
        {`3D interactive dish specimen for ${dishName || modelType}. Layers: ${layerSummary}. Target serving temperature ${targetTempC} degrees Celsius. State: ${exploded ? "exploded view" : "assembled"}, ${wireframeXray ? "wireframe X-ray enabled" : "solid studio PBR material"}. Use arrow keys to orbit, plus and minus to zoom, 0 to reset view.`}
      </p>

      {/* Instant studio poster layer until GLTF renders, or on WebGL fallback / eviction */}
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${
          modelReady && !webglFailed && !evicted ? "opacity-0 pointer-events-none" : "opacity-100"
        }`}
      >
        <Image
          src={posterUrl}
          alt={`${dishName || modelType} 3D studio render`}
          fill
          sizes="(max-width: 768px) 100vw, 50vw"
          className="object-cover"
          priority={false}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090c]/85 via-transparent to-transparent" />
      </div>

      {/* Live WebGL Viewport */}
      {!webglFailed && !evicted && (
        <div
          ref={containerRef}
          tabIndex={0}
          role="region"
          aria-label={`3D Specimen Viewer: ${dishName || modelType}`}
          aria-describedby={descId}
          className="absolute inset-0 cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22d3a6]"
        />
      )}

      {/* Evicted notice (single live WebGL context guard) */}
      {evicted && !webglFailed && (
        <div className="absolute bottom-3 left-3 right-3 z-10 flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#08090c]/90 px-3 py-2 backdrop-blur-md">
          <span className="font-mono-tech text-[11px] text-[#b7b3a8]">
            Studio poster active (another 3D viewport is live)
          </span>
          <button
            type="button"
            onClick={() => {
              setEvicted(false);
              setMountRevision((v) => v + 1);
            }}
            className="min-h-[32px] rounded-lg bg-[#ff6b2c] px-3 py-1 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] cursor-pointer"
          >
            Activate 3D
          </button>
        </div>
      )}

      {/* Accessible Telemetry HUD */}
      {!compact && !evicted && (
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-lg border border-white/12 bg-[#08090c]/85 px-2.5 py-1 font-mono-tech text-[11px] text-[#f5f1e8]">
            {modelType.toUpperCase()} • {targetTempC}°C TARGET
          </span>
          <span className="rounded-lg border border-white/12 bg-[#08090c]/85 px-2.5 py-1 font-mono-tech text-[11px] text-[#b7b3a8]">
            Drag / Arrows Orbit • +/- Zoom
          </span>
        </div>
      )}
    </div>
  );
}
