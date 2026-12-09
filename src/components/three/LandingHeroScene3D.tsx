"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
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
} from "./webgl-utils";

export type LandingHeroMode = "dispatch" | "craft" | "thermal";

interface LandingHeroScene3DProps {
  mode: LandingHeroMode;
  spinEnabled?: boolean;
}

interface ParsedLayer {
  index: number;
  baseY: number;
  object: THREE.Object3D;
}

export function LandingHeroScene3D({
  mode,
  spinEnabled = false,
}: LandingHeroScene3DProps) {
  const uid = useId();
  const descId = `hero-3d-desc-${uid}`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<LandingHeroMode>(mode);
  const spinRef = useRef<boolean>(spinEnabled);
  const requestRenderRef = useRef<(() => void) | null>(null);

  const [webglFallback, setWebglFallback] = useState(false);
  const [evicted, setEvicted] = useState(false);
  const [modelReady, setModelReady] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
    requestRenderRef.current?.();
  }, [mode]);

  useEffect(() => {
    spinRef.current = spinEnabled;
    requestRenderRef.current?.();
  }, [spinEnabled]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || evicted) return;

    let cancelled = false;
    setModelReady(false);
    setWebglFallback(false);

    const slotRelease = acquireWebGLSlot("hero-stage", () => {
      if (!cancelled) setEvicted(true);
    });

    const renderer = createSafeRenderer(container, {
      alpha: false,
      onContextLost: () => {
        if (!cancelled) setWebglFallback(true);
      },
    });
    if (!renderer) {
      slotRelease();
      setWebglFallback(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080a10);
    scene.fog = new THREE.FogExp2(0x080a10, 0.022);
    const disposeEnv = attachStudioEnvironment(renderer, scene, 0.85);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    const initialPos = new THREE.Vector3(4.1, 2.75, 4.9);
    const initialTarget = new THREE.Vector3(-1.25, 0.15, 0);
    camera.position.copy(initialPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.minDistance = 2.8;
    controls.maxDistance = 10.5;
    controls.minPolarAngle = 0.28;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.target.copy(initialTarget);
    controls.update();

    const key = new THREE.DirectionalLight(0xfff4e2, 2.0);
    key.position.set(4, 6, 4);
    scene.add(key);

    const rimWarm = new THREE.PointLight(0xff6b2c, 12, 18);
    rimWarm.position.set(-2.8, 2.0, -2.2);
    scene.add(rimWarm);

    const rimCool = new THREE.PointLight(0x22d3a6, 9, 18);
    rimCool.position.set(2.8, 1.6, -2.4);
    scene.add(rimCool);

    // City grid & instanced midnight Manhattan blocks matching poster-first LCP frame
    const grid = new THREE.GridHelper(32, 32, 0x3b445e, 0x161b29);
    grid.position.y = -0.62;
    scene.add(grid);

    const skyline = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x141b2b, roughness: 0.35, metalness: 0.65 }),
      72
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 72; i += 1) {
      const a = (i / 72) * Math.PI * 6;
      const r = 4.6 + (i % 10) * 1.1;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const h = x > 0 && z > 0 ? 0.25 : 0.9 + ((i * 5) % 8) * 0.42;
      dummy.position.set(x, -0.62 + h / 2, z);
      dummy.scale.set(0.85, h, 0.85);
      dummy.updateMatrix();
      skyline.setMatrixAt(i, dummy.matrix);
    }
    skyline.instanceMatrix.needsUpdate = true;
    scene.add(skyline);

    const arc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, -0.35, -3.2),
      new THREE.Vector3(-0.2, 1.9, -2.4),
      new THREE.Vector3(3.4, -0.35, -1.6),
    ]);
    scene.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(arc, 48, 0.045, 8, false),
        new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.85 })
      )
    );

    const arc2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.6, -0.4, -4.4),
      new THREE.Vector3(1.1, 1.35, -2.8),
      new THREE.Vector3(4.5, -0.35, -0.8),
    ]);
    scene.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(arc2, 48, 0.035, 8, false),
        new THREE.MeshBasicMaterial({ color: 0x22d3a6, transparent: true, opacity: 0.72 })
      )
    );

    const shadowPlane = createContactShadowMesh(2.9, -0.58);
    shadowPlane.position.set(0.35, -0.58, 0);
    scene.add(shadowPlane);

    const thermalAura = new THREE.Mesh(
      new THREE.TorusGeometry(1.52, 0.024, 10, 64),
      new THREE.MeshBasicMaterial({ color: 0xff6b2c, transparent: true, opacity: 0.45 })
    );
    thermalAura.rotation.x = Math.PI / 2;
    thermalAura.position.set(0.35, -0.48, 0);
    scene.add(thermalAura);

    const dishGroup = new THREE.Group();
    dishGroup.position.set(0.35, 0.08, 0);
    dishGroup.scale.setScalar(1.25);
    dishGroup.rotation.y = -0.45;
    scene.add(dishGroup);

    const parsedLayers: ParsedLayer[] = [];
    const loader = new GLTFLoader();
    loader.loadAsync(getDishModelGlbUrl("ramen")).then(
      (gltf) => {
        if (cancelled) {
          disposeObject3D(gltf.scene);
          return;
        }
        gltf.scene.traverse((obj) => {
          const match = obj.name.match(/^layer_(\d+)_/);
          if (match) {
            parsedLayers.push({
              index: Number(match[1]),
              baseY: obj.position.y,
              object: obj,
            });
          }
        });
        dishGroup.add(gltf.scene);
        setModelReady(true);
        scheduleTick();
      },
      () => {
        if (!cancelled) setWebglFallback(true);
      }
    );

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let isRunning = false;
    let viewportActive = true;
    let explodeT = modeRef.current === "craft" ? 1 : 0;
    let lastTime = performance.now();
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
      dirtyFrames = Math.max(dirtyFrames, 14);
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

      const curMode = modeRef.current;
      const targetExplode = curMode === "craft" ? 1 : 0;
      const explodeDelta = Math.abs(targetExplode - explodeT);
      if (explodeDelta > 0.002) {
        explodeT += (targetExplode - explodeT) * Math.min(1, dt * 8);
      } else {
        explodeT = targetExplode;
      }

      for (const l of parsedLayers) {
        l.object.position.y = l.baseY + explodeT * l.index * 0.36;
      }

      const auraMat = thermalAura.material as THREE.MeshBasicMaterial;
      auraMat.color.setHex(curMode === "thermal" ? 0x22d3a6 : 0xff6b2c);
      auraMat.opacity = curMode === "thermal" ? 0.85 : 0.4;

      const shouldSpin = spinRef.current && !prefersReducedMotion;
      if (shouldSpin) {
        dishGroup.rotation.y += dt * 0.32;
      }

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
  }, [evicted]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#080a10]">
      <p id={descId} className="sr-only">
        {`Interactive 3D hero showcase featuring the Kurogane Black-Garlic Tonkotsu dish over an illuminated Manhattan grid and dual courier telemetry arcs. Active mode: ${mode}. Use arrow keys to orbit, plus and minus to zoom, 0 to reset view.`}
      </p>

      {/* Poster backup while GLTF loads, if WebGL fails, or if evicted by spotlight/modal */}
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${
          modelReady && !webglFallback && !evicted ? "opacity-0 pointer-events-none" : "opacity-100"
        }`}
      >
        <Image
          src="/posters/hero-stage.webp"
          alt="CORSO 3D studio tonkotsu specimen above illuminated Manhattan dispatch routes"
          fill
          sizes="100vw"
          className="object-cover object-right"
          priority
        />
      </div>

      {!webglFallback && !evicted && (
        <div
          ref={containerRef}
          tabIndex={0}
          role="region"
          aria-label="CORSO Interactive 3D Hero Stage"
          aria-describedby={descId}
          className="absolute inset-0 cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22d3a6]"
        />
      )}
    </div>
  );
}
