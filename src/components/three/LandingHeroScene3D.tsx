"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { buildProceduralDish } from "./dish-builders";
import { createSafeRenderer, disposeObject3D } from "./webgl-utils";

export type LandingHeroMode = "dispatch" | "craft" | "thermal";

interface LandingHeroScene3DProps {
  mode: LandingHeroMode;
}

export function LandingHeroScene3D({ mode }: LandingHeroScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<LandingHeroMode>(mode);
  const pointerRef = useRef({ x: 0, y: 0 });
  const [webglFallback, setWebglFallback] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = createSafeRenderer(container, { alpha: false });
    if (!renderer) {
      setWebglFallback(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080a10);
    scene.fog = new THREE.FogExp2(0x080a10, 0.016);

    const camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      140
    );
    camera.position.set(8.5, 7.2, 11.2);
    camera.lookAt(-1.4, 1.6, 0);

    // Rich studio + nocturnal city lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 1.15));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
    sun.position.set(14, 22, 12);
    scene.add(sun);

    const emberLight = new THREE.PointLight(0xff6b2c, 32, 34);
    emberLight.position.set(1.5, 4.8, 2.0);
    scene.add(emberLight);

    const emeraldLight = new THREE.PointLight(0x22d3a6, 22, 30);
    emeraldLight.position.set(-5, 4.5, -3);
    scene.add(emeraldLight);

    // Architectural Grid Floor
    const grid = new THREE.GridHelper(48, 48, 0x3b445e, 0x1a2030);
    grid.position.y = -0.02;
    scene.add(grid);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 0.9, metalness: 0.1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    scene.add(ground);

    // Instanced Procedural City Skyline (low foreground blocks, dramatic rear skyline so nothing blocks camera)
    const towerCount = 130;
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x1a2234,
      emissive: 0x0f172a,
      emissiveIntensity: 0.75,
      roughness: 0.35,
      metalness: 0.65,
    });
    const instancedTowers = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < towerCount; i += 1) {
      const angle = (i / towerCount) * Math.PI * 10 + (i % 3) * 0.4;
      const dist = 4.6 + (i % 13) * 1.15;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const w = 0.7 + (i % 4) * 0.3;
      // Keep foreground quadrant (+x, +z) low so camera sightline to hero dish & arcs is 100% clear
      const inForeground = x > 0.5 && z > 1.5;
      const h = inForeground
        ? 0.35 + (i % 3) * 0.28
        : 0.9 + ((i * 7) % 8) * 0.42;
      dummy.position.set(x, h / 2, z);
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      instancedTowers.setMatrixAt(i, dummy.matrix);
    }
    instancedTowers.instanceMatrix.needsUpdate = true;
    scene.add(instancedTowers);

    // 5 Illuminated Restaurant Kitchen Hubs
    const hubSpecs = [
      { pos: new THREE.Vector3(-4.2, 0, -2.5), color: 0xff6b2c },
      { pos: new THREE.Vector3(4.5, 0, -3.4), color: 0xf5b942 },
      { pos: new THREE.Vector3(5.2, 0, 3.6), color: 0x3b82f6 },
      { pos: new THREE.Vector3(-5.0, 0, 4.2), color: 0xef4444 },
      { pos: new THREE.Vector3(0.4, 0, 5.8), color: 0x22d3a6 },
    ];

    const hubBeacons: THREE.Mesh[] = [];
    hubSpecs.forEach((hub) => {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.55, 0.25, 24),
        new THREE.MeshStandardMaterial({ color: 0x1b202c, metalness: 0.7, roughness: 0.2 })
      );
      base.position.copy(hub.pos);
      scene.add(base);

      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 3.2, 12),
        new THREE.MeshBasicMaterial({ color: hub.color, transparent: true, opacity: 0.7 })
      );
      pillar.position.set(hub.pos.x, 1.6, hub.pos.z);
      scene.add(pillar);
      hubBeacons.push(pillar);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.025, 8, 36),
        new THREE.MeshBasicMaterial({ color: hub.color, transparent: true, opacity: 0.85 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(hub.pos.x, 0.06, hub.pos.z);
      scene.add(ring);
    });

    // Curved 3D Bezier Dispatch Arcs & Animated Thermal Courier Pods
    interface CourierPod {
      mesh: THREE.Group;
      curve: THREE.QuadraticBezierCurve3;
      speed: number;
      offset: number;
      halo: THREE.Mesh;
    }

    const courierPods: CourierPod[] = [];
    const routes: Array<[THREE.Vector3, THREE.Vector3, number]> = [
      [hubSpecs[0].pos, hubSpecs[2].pos, 0xff6b2c],
      [hubSpecs[1].pos, hubSpecs[3].pos, 0xf5b942],
      [hubSpecs[2].pos, hubSpecs[4].pos, 0x3b82f6],
      [hubSpecs[3].pos, hubSpecs[0].pos, 0x22d3a6],
      [hubSpecs[4].pos, hubSpecs[1].pos, 0xff6b2c],
      [hubSpecs[0].pos, new THREE.Vector3(2.2, 0, 1.4), 0x22d3a6],
    ];

    routes.forEach(([start, end, col], idx) => {
      const mid = start
        .clone()
        .add(end)
        .multiplyScalar(0.5);
      mid.y = 2.6 + (idx % 3) * 0.9;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(start.x, 0.45, start.z),
        mid,
        new THREE.Vector3(end.x, 0.45, end.z)
      );
      const tubeGeo = new THREE.TubeGeometry(curve, 44, 0.045, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.78,
      });
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));

      const podGroup = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 1),
        new THREE.MeshStandardMaterial({
          color: 0xf5f1e8,
          emissive: col,
          emissiveIntensity: 0.9,
          metalness: 0.5,
          roughness: 0.2,
        })
      );
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.032, 8, 24),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.92 })
      );
      halo.rotation.x = Math.PI / 2;
      podGroup.add(body, halo);
      scene.add(podGroup);

      courierPods.push({
        mesh: podGroup,
        curve,
        speed: 0.12 + (idx % 3) * 0.04,
        offset: idx * 0.17,
        halo,
      });
    });

    // Centerpiece Hero Plated 3D Dish + Orbital Telemetry Rings
    const heroGroup = new THREE.Group();
    heroGroup.position.set(1.7, 3.25, 0.6);
    const ramen = buildProceduralDish("ramen", {
      primaryColor: "#241914",
      secondaryColor: "#e6b86a",
      accentColor: "#ff6b2c",
      garnishColor: "#4ade80",
      steamIntensity: 1.0,
    });
    ramen.group.scale.setScalar(1.45);
    heroGroup.add(ramen.group);

    const orbRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(2.3, 0.022, 10, 72),
      new THREE.MeshBasicMaterial({ color: 0xff6b2c, transparent: true, opacity: 0.65 })
    );
    orbRing1.rotation.x = Math.PI / 2.2;
    const orbRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(2.7, 0.015, 10, 72),
      new THREE.MeshBasicMaterial({ color: 0x22d3a6, transparent: true, opacity: 0.45 })
    );
    orbRing2.rotation.x = Math.PI / 1.8;
    orbRing2.rotation.y = 0.4;
    heroGroup.add(orbRing1, orbRing2);

    // Orbiting mini food satellites (pizza, burger, sushi)
    const satPizza = buildProceduralDish("pizza", { steamIntensity: 0 }).group;
    satPizza.scale.setScalar(0.35);
    const satBurger = buildProceduralDish("burger", { steamIntensity: 0 }).group;
    satBurger.scale.setScalar(0.35);
    const satSushi = buildProceduralDish("sushi", { steamIntensity: 0 }).group;
    satSushi.scale.setScalar(0.35);
    const satGroup = new THREE.Group();
    satPizza.position.set(3.1, 0.1, 0);
    satBurger.position.set(-1.55, 0.3, 2.68);
    satSushi.position.set(-1.55, -0.2, -2.68);
    satGroup.add(satPizza, satBurger, satSushi);
    heroGroup.add(satGroup);

    scene.add(heroGroup);

    // Volumetric Fresnel + Pulse Thermal Shield Dome (Custom GLSL ShaderMaterial)
    const shieldUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0.03 },
      uColorHot: { value: new THREE.Color(0xff6b2c) },
      uColorCold: { value: new THREE.Color(0x22d3a6) },
    };
    const shieldShaderMat = new THREE.ShaderMaterial({
      uniforms: shieldUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColorHot;
        uniform vec3 uColorCold;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          float rim = pow(1.0 - abs(vNormal.z), 2.4);
          float scan = 0.55 + 0.45 * sin(vWorldPos.y * 9.0 - uTime * 3.8);
          float grid = smoothstep(0.86, 0.99, abs(sin(vWorldPos.x * 6.0 + vWorldPos.z * 6.0)));
          vec3 tint = mix(uColorCold, uColorHot, 0.35 + 0.35 * sin(uTime + vWorldPos.y));
          float alpha = uOpacity * (0.28 + rim * 1.15 + grid * 0.45) * scan;
          gl_FragColor = vec4(tint, clamp(alpha, 0.0, 0.85));
        }
      `,
    });
    const thermalShield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(3.4, 2),
      shieldShaderMat
    );
    thermalShield.position.copy(heroGroup.position);
    scene.add(thermalShield);

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointerRef.current.x = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      pointerRef.current.y = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    };
    window.addEventListener("pointermove", onPointerMove);

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const motionScale = reducedMotion ? 0.15 : 1;

    let lastTime = performance.now();
    let elapsed = 0;
    let rafId = 0;
    const camTarget = new THREE.Vector3(-1.3, 1.8, 0);
    const desiredCamPos = new THREE.Vector3();

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000) * motionScale;
      lastTime = now;
      elapsed += dt;

      const curMode = modeRef.current;
      const px = reducedMotion ? 0 : pointerRef.current.x;
      const py = reducedMotion ? 0 : pointerRef.current.y;

      if (curMode === "dispatch") {
        desiredCamPos.set(6.8 + px * 1.4, 6.2 - py * 0.7, 9.8);
        camTarget.lerp(new THREE.Vector3(-0.9, 2.1, 0), dt * 3);
      } else if (curMode === "craft") {
        desiredCamPos.set(4.6 + px * 0.9, 4.4 - py * 0.5, 5.4);
        camTarget.lerp(new THREE.Vector3(1.1, 3.1, 0.4), dt * 4);
      } else {
        desiredCamPos.set(
          Math.cos(elapsed * 0.22) * 7.6 + px,
          5.8 - py * 0.7,
          Math.sin(elapsed * 0.22) * 7.6
        );
        camTarget.lerp(new THREE.Vector3(0.4, 2.7, 0.2), dt * 3);
      }

      camera.position.lerp(desiredCamPos, Math.min(1, dt * 3.2));
      camera.lookAt(camTarget);

      heroGroup.position.y = 3.25 + Math.sin(elapsed * 1.4) * 0.14;
      ramen.group.rotation.y += dt * 0.35;
      satGroup.rotation.y -= dt * 0.28;
      satPizza.rotation.y += dt * 0.8;
      satBurger.rotation.y += dt * 0.8;
      satSushi.rotation.y += dt * 0.8;
      orbRing1.rotation.z += dt * 0.45;
      orbRing2.rotation.z -= dt * 0.32;

      if (ramen.steam) {
        ramen.steam.update(dt, 0.95);
      }

      courierPods.forEach((pod) => {
        const t = (elapsed * pod.speed + pod.offset) % 1;
        const pos = pod.curve.getPointAt(t);
        const tangent = pod.curve.getTangentAt(t);
        pod.mesh.position.copy(pos);
        pod.mesh.lookAt(pos.clone().add(tangent));
        pod.halo.scale.setScalar(1 + Math.sin(elapsed * 4 + pod.offset * 10) * 0.14);
      });

      const targetOpacity = curMode === "thermal" ? 0.55 : 0.08;
      shieldUniforms.uOpacity.value +=
        (targetOpacity - shieldUniforms.uOpacity.value) * Math.min(1, dt * 4);
      shieldUniforms.uTime.value = elapsed;
      thermalShield.rotation.y += dt * 0.2;
      thermalShield.position.y = heroGroup.position.y;

      hubBeacons.forEach((b, idx) => {
        const m = b.material as THREE.MeshBasicMaterial;
        m.opacity = 0.45 + Math.sin(elapsed * 2.5 + idx) * 0.25;
      });

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      ro.disconnect();
      disposeObject3D(scene);
      renderer.dispose();
    };
  }, []);

  if (webglFallback) {
    return (
      <div className="absolute inset-0 bg-telemetry-grid bg-[#08090c] flex items-center justify-center">
        <div className="text-xs font-mono-tech uppercase tracking-[0.25em] text-[#ff6b2c]/70">
          Spatial Dispatch Grid Active
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    />
  );
}
