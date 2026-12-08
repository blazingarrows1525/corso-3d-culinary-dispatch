"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createSafeRenderer, disposeObject3D } from "./webgl-utils";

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
  heightClass?: string;
}

export function SpatialOpsScene3D({
  districts,
  heightClass = "h-[360px]",
}: SpatialOpsScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = createSafeRenderer(container, { alpha: false });
    if (!renderer) {
      setWebglFailed(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080a0f);
    scene.fog = new THREE.FogExp2(0x080a0f, 0.032);

    const camera = new THREE.PerspectiveCamera(
      44,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(0, 8.2, 11.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(8, 14, 9);
    scene.add(key);

    const grid = new THREE.GridHelper(24, 24, 0x263044, 0x131722);
    scene.add(grid);

    // Sweeping radar ring
    const radarRing = new THREE.Mesh(
      new THREE.RingGeometry(4.8, 5.05, 64),
      new THREE.MeshBasicMaterial({
        color: 0x22d3a6,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      })
    );
    radarRing.rotation.x = -Math.PI / 2;
    radarRing.position.y = 0.03;
    scene.add(radarRing);

    const columns: THREE.Mesh[] = [];
    const safeList = districts.length > 0 ? districts : [];
    safeList.forEach((d, idx) => {
      const angle = (idx / Math.max(1, safeList.length)) * Math.PI * 2;
      const radius = 3.8;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const h = 1.1 + Math.max(0.4, d.orderCount * 0.95 + d.activeCount * 0.8);
      const col = new THREE.Color(d.accentColor || "#ff6b2c");

      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.48, h, 24),
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.4,
          roughness: 0.25,
          metalness: 0.5,
        })
      );
      bar.position.set(x, h / 2, z);
      scene.add(bar);
      columns.push(bar);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.025, 8, 32),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.set(x, 0.06, z);
      scene.add(halo);

      // Arc to center dispatch core
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, 0.3, z),
        new THREE.Vector3(x * 0.5, 2.2 + (idx % 2) * 0.5, z * 0.5),
        new THREE.Vector3(0, 0.6, 0)
      );
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)),
          new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.45 })
        )
      );
    });

    // Central Dispatch Core Crystal
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.65, 1),
      new THREE.MeshStandardMaterial({
        color: 0x22d3a6,
        emissive: 0x22d3a6,
        emissiveIntensity: 0.55,
        metalness: 0.6,
        roughness: 0.18,
      })
    );
    core.position.set(0, 1.1, 0);
    scene.add(core);

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let lastTime = performance.now();
    let elapsed = 0;
    let rafId = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      core.rotation.y += dt * 0.7;
      core.position.y = 1.1 + Math.sin(elapsed * 2) * 0.15;
      const scalePulse = ((elapsed * 0.45) % 1) * 1.45 + 0.25;
      radarRing.scale.setScalar(scalePulse);
      (radarRing.material as THREE.MeshBasicMaterial).opacity =
        Math.max(0, 0.6 - ((elapsed * 0.45) % 1) * 0.6);

      controls.update();
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
    };
  }, [districts]);

  if (webglFailed) {
    return (
      <div
        className={`${heightClass} w-full rounded-2xl border border-white/10 bg-[#0c0e14] flex items-center justify-center p-6`}
      >
        <span className="text-xs font-mono-tech text-[#22d3a6] uppercase tracking-widest">
          Spatial Fleet Observatory Active ({districts.length} Hubs)
        </span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${heightClass} w-full relative overflow-hidden rounded-2xl cursor-grab active:cursor-grabbing`}
      aria-label="3D spatial operations observatory"
    />
  );
}
