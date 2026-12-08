"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Dish3DConfig, Model3DType } from "@/lib/types";
import { buildProceduralDish } from "./dish-builders";
import { createSafeRenderer, disposeObject3D } from "./webgl-utils";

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
}

export function DishShowcase3D({
  modelType,
  config,
  targetTempC,
  exploded = false,
  showThermalAura = true,
  autoSpin = true,
  wireframeXray = false,
  heightClass = "h-[340px]",
  compact = false,
}: DishShowcase3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const explodedRef = useRef(exploded);
  const auraRef = useRef(showThermalAura);
  const spinRef = useRef(autoSpin);
  const xrayRef = useRef(wireframeXray);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    explodedRef.current = exploded;
    auraRef.current = showThermalAura;
    spinRef.current = autoSpin;
    xrayRef.current = wireframeXray;
  }, [exploded, showThermalAura, autoSpin, wireframeXray]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = createSafeRenderer(container, { alpha: true });
    if (!renderer) {
      setWebglFailed(true);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      compact ? 40 : 38,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      50
    );
    camera.position.set(0, compact ? 1.85 : 2.1, compact ? 3.4 : 3.7);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.0;
    controls.maxDistance = 6.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;

    // Dramatic studio culinary lighting
    scene.add(new THREE.AmbientLight(0xf5f1e8, 0.55));
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(3.5, 5.5, 4.0);
    keyLight.castShadow = true;
    scene.add(keyLight);

    const isHot = targetTempC >= 30;
    const rimColor = isHot ? 0xff6b2c : 0x3b82f6;
    const rimLight = new THREE.PointLight(rimColor, 4.2, 10);
    rimLight.position.set(-2.5, 1.8, -2.0);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight(0x22d3a6, 1.8, 10);
    fillLight.position.set(2.5, 0.8, -2.5);
    scene.add(fillLight);

    // Pedestal ring
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.65, 0.06, 48),
      new THREE.MeshStandardMaterial({
        color: 0x13161f,
        roughness: 0.35,
        metalness: 0.6,
      })
    );
    pedestal.position.y = -0.62;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    // Thermal aura rings
    const auraGroup = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: rimColor,
      transparent: true,
      opacity: 0.65,
    });
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.015, 10, 64), ringMat);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = -0.58;

    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.36, 0.008, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0x22d3a6, transparent: true, opacity: 0.45 })
    );
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = -0.56;
    auraGroup.add(outerRing, innerRing);
    scene.add(auraGroup);

    const dish = buildProceduralDish(modelType, config);
    scene.add(dish.group);

    let explodeProgress = explodedRef.current ? 1 : 0;
    let appliedXray: boolean | null = null;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lastTime = performance.now();
    let rafId = 0;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (spinRef.current && !reducedMotion) {
        dish.group.rotation.y += dt * 0.42;
      }

      if (appliedXray !== xrayRef.current) {
        appliedXray = xrayRef.current;
        dish.group.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((mat) => {
            const std = mat as THREE.MeshStandardMaterial;
            if (!std || !("wireframe" in std)) return;
            if (!std.userData.__origSaved) {
              std.userData.__origSaved = true;
              std.userData.__wire = Boolean(std.wireframe);
              std.userData.__emissive = std.emissive ? std.emissive.getHex() : 0x000000;
              std.userData.__emissiveIntensity = std.emissiveIntensity ?? 0;
              std.userData.__opacity = std.opacity ?? 1;
              std.userData.__transparent = Boolean(std.transparent);
            }
            if (appliedXray) {
              std.wireframe = true;
              if (std.emissive) {
                std.emissive.setHex(0x22d3a6);
                std.emissiveIntensity = 0.85;
              }
              std.transparent = true;
              std.opacity = 0.78;
            } else {
              std.wireframe = Boolean(std.userData.__wire);
              if (std.emissive) {
                std.emissive.setHex(Number(std.userData.__emissive ?? 0));
                std.emissiveIntensity = Number(std.userData.__emissiveIntensity ?? 0);
              }
              std.transparent = Boolean(std.userData.__transparent);
              std.opacity = Number(std.userData.__opacity ?? 1);
            }
            std.needsUpdate = true;
          });
        });
      }

      const targetExplode = explodedRef.current ? 1 : 0;
      explodeProgress += (targetExplode - explodeProgress) * Math.min(1, dt * 6);
      dish.layers.forEach((layer, idx) => {
        const baseY = Number(layer.userData.baseY ?? 0);
        layer.position.y = baseY + explodeProgress * idx * 0.34;
      });

      auraGroup.visible = auraRef.current;
      if (auraGroup.visible) {
        outerRing.rotation.z += dt * 0.35;
        innerRing.rotation.z -= dt * 0.5;
        ringMat.opacity = 0.45 + Math.sin(now * 0.003) * 0.2;
      }

      if (dish.steam) {
        dish.steam.update(dt, config?.steamIntensity ?? 0.65);
      }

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
  }, [modelType, config, targetTempC, compact]);

  if (webglFailed) {
    return (
      <div
        className={`${heightClass} w-full rounded-2xl border border-white/10 bg-[#111319] flex flex-col items-center justify-center p-6 text-center`}
      >
        <div className="text-xs font-mono-tech uppercase tracking-widest text-[#ff6b2c]">
          3D Culinary Model ({modelType})
        </div>
        <p className="mt-2 text-sm text-[#b7b3a8]">
          Target Core Temperature: {targetTempC}°C
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${heightClass} w-full relative overflow-hidden rounded-2xl cursor-grab active:cursor-grabbing`}
      aria-label={`Interactive 3D model of ${modelType} dish`}
    />
  );
}
