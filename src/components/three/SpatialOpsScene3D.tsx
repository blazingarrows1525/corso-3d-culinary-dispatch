"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { OrderRecord } from "@/lib/types";
import {
  acquireWebGLSlot,
  attachStudioEnvironment,
  bindAccessibleOrbitControls,
  createSafeRenderer,
  createViewportPauseController,
  disposeObject3D,
  disposeSafeRenderer,
} from "./webgl-utils";

export interface DistrictStatNode {
  restaurantId: string;
  name: string;
  district: string;
  lat: number;
  lng: number;
  accentColor: string;
  orderCount: number;
  activeCount: number;
  avgTempDeltaC: number;
}

interface SpatialOpsScene3DProps {
  districts: DistrictStatNode[];
  activeOrders?: OrderRecord[];
  heightClass?: string;
}

function projectGeoToWorld(
  lat: number,
  lng: number,
  centerLat: number,
  centerLng: number
): { x: number; z: number } {
  const cosLat = Math.cos((centerLat * Math.PI) / 180);
  const scale = 235;
  const rawX = (lng - centerLng) * cosLat * scale;
  const rawZ = -(lat - centerLat) * scale;
  return {
    x: Math.max(-7.6, Math.min(7.6, rawX)),
    z: Math.max(-7.6, Math.min(7.6, rawZ)),
  };
}

export function SpatialOpsScene3D({
  districts,
  activeOrders = [],
  heightClass = "h-[360px]",
}: SpatialOpsScene3DProps) {
  const uid = useId();
  const descId = `spatial-ops-desc-${uid}`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [evicted, setEvicted] = useState(false);
  const [mountRevision, setMountRevision] = useState(0);

  const geoSummary = useMemo(() => {
    if (districts.length === 0) return "No active district hubs.";
    return districts
      .map(
        (d) =>
          `${d.district} (${d.name} at ${d.lat.toFixed(3)}N ${d.lng.toFixed(3)}W): ${d.orderCount} orders, ${d.activeCount} active, avg thermal delta ${d.avgTempDeltaC}°C`
      )
      .join("; ");
  }, [districts]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || evicted) return;

    let cancelled = false;
    setWebglFailed(false);

    const slotRelease = acquireWebGLSlot(`spatial-ops-${uid}`, () => {
      if (!cancelled) setEvicted(true);
    });

    const renderer = createSafeRenderer(container, {
      alpha: false,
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
    scene.background = new THREE.Color(0x080a0f);
    scene.fog = new THREE.FogExp2(0x080a0f, 0.028);
    const disposeEnv = attachStudioEnvironment(renderer, scene, 0.78);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    const initialPos = new THREE.Vector3(0, 8.6, 11.4);
    const initialTarget = new THREE.Vector3(0, 0.4, 0);
    camera.position.copy(initialPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4.5;
    controls.maxDistance = 20;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.target.copy(initialTarget);
    controls.update();

    const key = new THREE.DirectionalLight(0xfff4e2, 1.55);
    key.position.set(6, 11, 5);
    scene.add(key);

    const fillCool = new THREE.PointLight(0x22d3a6, 8, 24);
    fillCool.position.set(-5, 4, -5);
    scene.add(fillCool);

    // River basin + geographic grid
    const waterPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshStandardMaterial({ color: 0x070d18, roughness: 0.85, metalness: 0.15 })
    );
    waterPlane.rotation.x = -Math.PI / 2;
    waterPlane.position.y = -0.04;
    scene.add(waterPlane);

    // Geographic land polygon (Manhattan island deck approx.)
    const islandDeck = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 0.08, 13.8),
      new THREE.MeshStandardMaterial({ color: 0x0f141e, roughness: 0.75, metalness: 0.2 })
    );
    islandDeck.rotation.y = 0.24;
    islandDeck.position.y = -0.02;
    scene.add(islandDeck);

    const grid = new THREE.GridHelper(20, 20, 0x263147, 0x131926);
    grid.position.y = 0.025;
    scene.add(grid);

    const centerLat =
      districts.length > 0
        ? districts.reduce((s, d) => s + d.lat, 0) / districts.length
        : 40.733;
    const centerLng =
      districts.length > 0
        ? districts.reduce((s, d) => s + d.lng, 0) / districts.length
        : -73.994;

    // Equirectangular lat/lng district nodes
    const hubCurves: Array<{
      curve: THREE.CatmullRomCurve3;
      baseProgress: number;
      speed: number;
    }> = [];

    districts.forEach((d, idx) => {
      const { x, z } = projectGeoToWorld(d.lat, d.lng, centerLat, centerLng);
      const col = new THREE.Color(d.accentColor || "#ff6b2c");
      const h = Math.max(0.95, 0.75 + Math.max(1, d.orderCount) * 0.42);

      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.36, h, 24),
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.34,
          roughness: 0.25,
          metalness: 0.4,
        })
      );
      bar.position.set(x, h / 2, z);
      scene.add(bar);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.68, 0.024, 8, 32),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.set(x, 0.05, z);
      scene.add(halo);

      // Dispatch telemetry link toward central hub
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, 0.28, z),
        new THREE.Vector3(x * 0.5, 1.95 + (idx % 2) * 0.45, z * 0.5),
        new THREE.Vector3(0, 0.55, 0)
      );
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)),
          new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.42 })
        )
      );

      // Add a fallback patrol route per active hub if live orders list is empty
      if (activeOrders.length === 0) {
        hubCurves.push({
          curve: new THREE.CatmullRomCurve3([
            new THREE.Vector3(x, 0.22, z),
            new THREE.Vector3(x * 0.5, 1.35 + (idx % 2) * 0.3, z * 0.5),
            new THREE.Vector3(0, 0.35, 0),
          ]),
          baseProgress: (idx * 0.23) % 1,
          speed: 0.08 + (idx % 3) * 0.025,
        });
      }
    });

    // Live active order courier routes plotted strictly by kitchen -> drop coordinates
    const courierCurves =
      activeOrders.length > 0
        ? activeOrders.slice(0, 32).map((o, idx) => {
            const kPos = projectGeoToWorld(o.kitchenLat, o.kitchenLng, centerLat, centerLng);
            const dPos = projectGeoToWorld(o.deliveryLat, o.deliveryLng, centerLat, centerLng);
            const curve = new THREE.CatmullRomCurve3([
              new THREE.Vector3(kPos.x, 0.24, kPos.z),
              new THREE.Vector3(
                (kPos.x + dPos.x) * 0.5,
                1.5 + (idx % 3) * 0.3,
                (kPos.z + dPos.z) * 0.5
              ),
              new THREE.Vector3(dPos.x, 0.24, dPos.z),
            ]);
            scene.add(
              new THREE.Line(
                new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)),
                new THREE.LineBasicMaterial({
                  color: 0x3b82f6,
                  transparent: true,
                  opacity: 0.65,
                })
              )
            );
            return {
              curve,
              baseProgress: Math.max(0.05, Math.min(0.95, (o.progressPct || 25) / 100)),
              speed: ["PICKED_UP", "IN_TRANSIT", "ARRIVING"].includes(o.status) ? 0.06 : 0.015,
            };
          })
        : hubCurves;

    // Single InstancedMesh draw call for all couriers on the map
    const courierCount = Math.max(1, courierCurves.length);
    const courierInstanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.28, 0.18, 0.42),
      new THREE.MeshStandardMaterial({
        color: 0xf5f1e8,
        emissive: 0x22d3a6,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.45,
      }),
      courierCount
    );
    scene.add(courierInstanced);

    // Central Dispatch Anchor
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 1),
      new THREE.MeshStandardMaterial({
        color: 0x22d3a6,
        emissive: 0x22d3a6,
        emissiveIntensity: 0.55,
        metalness: 0.6,
        roughness: 0.18,
      })
    );
    core.position.set(0, 0.95, 0);
    scene.add(core);

    const radarRing = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.64, 48),
      new THREE.MeshBasicMaterial({
        color: 0x22d3a6,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
      })
    );
    radarRing.rotation.x = -Math.PI / 2;
    radarRing.position.set(0, 0.04, 0);
    scene.add(radarRing);

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let isRunning = false;
    let viewportActive = true;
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

    const dummyPod = new THREE.Object3D();

    const tick = (now: number) => {
      rafId = 0;
      isRunning = false;
      if (cancelled || !viewportActive) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      core.rotation.y += prefersReducedMotion ? 0 : dt * 0.55;
      core.position.y = 0.95 + Math.sin(elapsed * 1.8) * 0.12;
      const scalePulse = ((elapsed * 0.42) % 1) * 1.4 + 0.35;
      radarRing.scale.setScalar(scalePulse);
      (radarRing.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0,
        0.55 - ((elapsed * 0.42) % 1) * 0.55
      );

      for (let i = 0; i < courierCurves.length; i += 1) {
        const entry = courierCurves[i];
        const t = (entry.baseProgress + elapsed * entry.speed) % 1;
        const pos = entry.curve.getPointAt(t);
        const tan = entry.curve.getTangentAt(t);
        dummyPod.position.copy(pos);
        dummyPod.lookAt(pos.clone().add(tan));
        dummyPod.updateMatrix();
        courierInstanced.setMatrixAt(i, dummyPod.matrix);
      }
      courierInstanced.instanceMatrix.needsUpdate = true;

      const controlsChanged = controls.update();
      renderer.render(scene, camera);

      if (dirtyFrames > 0) dirtyFrames -= 1;

      const keepAnimating =
        !prefersReducedMotion && (courierCurves.length > 0 || controlsChanged || dirtyFrames > 0);
      if (keepAnimating || controlsChanged || dirtyFrames > 0) {
        scheduleTick();
      }
    };

    scheduleTick();

    return () => {
      cancelled = true;
      stopTick();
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
  }, [uid, districts, activeOrders, evicted, mountRevision]);

  if (webglFailed) {
    return (
      <div
        role="region"
        aria-label="Geographic district hub summary"
        className={`${heightClass} w-full rounded-2xl border border-white/10 bg-[#0c0e14] flex flex-col items-center justify-center p-6 text-center gap-2`}
      >
        <span className="text-xs font-mono-tech text-[#22d3a6] uppercase tracking-widest">
          Geographic Dispatch Observatory ({districts.length} Hubs)
        </span>
        <p className="text-xs text-[#b7b3a8] max-w-xl">{geoSummary}</p>
      </div>
    );
  }

  return (
    <div className={`${heightClass} w-full relative overflow-hidden rounded-2xl bg-[#080a0f]`}>
      <p id={descId} className="sr-only">
        {`3D geographic latitude and longitude operations map showing Manhattan districts and instanced courier routes. ${geoSummary}. Use arrow keys to orbit, plus and minus to zoom, 0 to reset view.`}
      </p>

      {evicted ? (
        <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center gap-3 border border-white/10 rounded-2xl">
          <p className="text-xs font-mono-tech text-[#b7b3a8] max-w-lg">{geoSummary}</p>
          <button
            type="button"
            onClick={() => {
              setEvicted(false);
              setMountRevision((v) => v + 1);
            }}
            className="min-h-[36px] rounded-xl bg-[#22d3a6] px-4 py-1.5 text-xs font-semibold text-[#08090c] cursor-pointer"
          >
            Activate 3D Geographic Map
          </button>
        </div>
      ) : (
        <div
          ref={containerRef}
          tabIndex={0}
          role="region"
          aria-label="3D Geographic District Operations Map"
          aria-describedby={descId}
          className="h-full w-full cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22d3a6]"
        />
      )}
    </div>
  );
}
