"use client";

import Image from "next/image";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { OrderRecord } from "@/lib/types";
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

export type Evidence3DViewMode =
  | "route"
  | "thermal_graph"
  | "kitchen_seal"
  | "pod_dropzone";

export type RouteCameraPreset = "overview" | "follow" | "dropzone";

interface OrderEvidence3DProps {
  order: OrderRecord;
  viewMode: Evidence3DViewMode;
  cameraPreset?: RouteCameraPreset;
  scrubProgressPct?: number | null;
  heightClass?: string;
}

export function OrderEvidence3D({
  order,
  viewMode,
  cameraPreset = "overview",
  scrubProgressPct = null,
  heightClass = "h-[430px]",
}: OrderEvidence3DProps) {
  const uid = useId();
  const descId = `order-evidence-desc-${uid}`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const presetRef = useRef<RouteCameraPreset>(cameraPreset);
  const scrubRef = useRef<number | null>(scrubProgressPct);
  const requestRenderRef = useRef<(() => void) | null>(null);

  const [webglFailed, setWebglFailed] = useState(false);
  const [evicted, setEvicted] = useState(false);
  const [mountRevision, setMountRevision] = useState(0);

  const primaryModel = order.items[0]?.model3dType || "ramen";
  const posterUrl = getDishPosterUrl(primaryModel);

  const sceneSummary = useMemo(() => {
    const pts = order.telemetryPoints?.length || 0;
    return `Order ${order.id} 3D evidence in ${viewMode.replace("_", " ")} view. Status: ${order.status}, current temp ${order.currentTempC}°C versus target ${order.targetTempC}°C, transit progress ${scrubProgressPct ?? order.progressPct}%, ${pts} telemetry samples.`;
  }, [order, viewMode, scrubProgressPct]);

  useEffect(() => {
    presetRef.current = cameraPreset;
    requestRenderRef.current?.();
  }, [cameraPreset]);

  useEffect(() => {
    scrubRef.current = scrubProgressPct;
    requestRenderRef.current?.();
  }, [scrubProgressPct]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || evicted) return;

    let cancelled = false;
    setWebglFailed(false);

    const slotRelease = acquireWebGLSlot(`order-evidence-${uid}`, () => {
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
    scene.background = new THREE.Color(0x090b10);
    scene.fog = new THREE.FogExp2(0x090b10, 0.025);
    const disposeEnv = attachStudioEnvironment(renderer, scene, 0.85);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 120);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;

    const dirLight = new THREE.DirectionalLight(0xfff5e8, 1.9);
    dirLight.position.set(10, 16, 10);
    scene.add(dirLight);

    const accentWarm = new THREE.PointLight(0xff6b2c, 6, 22);
    accentWarm.position.set(-5, 5, -4);
    scene.add(accentWarm);

    const accentEmerald = new THREE.PointLight(0x22d3a6, 5, 22);
    accentEmerald.position.set(5, 5, 4);
    scene.add(accentEmerald);

    const grid = new THREE.GridHelper(34, 34, 0x2a3142, 0x151924);
    scene.add(grid);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ color: 0x0b0d14, roughness: 0.9, metalness: 0.1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    scene.add(ground);

    const initialPos = new THREE.Vector3(0, 9.5, 13.5);
    const initialTarget = new THREE.Vector3(0, 0.8, 0);
    let updateScene: (dt: number, elapsed: number) => void = () => {};
    let hasContinuousAnim = true;

    if (viewMode === "route") {
      initialPos.set(0, 9.5, 13.5);
      initialTarget.set(0, 0.8, 0);

      const bGeo = new THREE.BoxGeometry(1, 1, 1);
      const bMat = new THREE.MeshStandardMaterial({
        color: 0x141824,
        roughness: 0.5,
        metalness: 0.5,
      });
      const buildings = new THREE.InstancedMesh(bGeo, bMat, 72);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 72; i += 1) {
        const x = ((i % 9) - 4) * 3.1 + (i % 2) * 0.4;
        const z = (Math.floor(i / 9) - 4) * 3.1;
        const nearCorridor = Math.abs(z - x * 0.12) < 1.8 && Math.abs(x) < 7;
        const h = nearCorridor ? 0.5 : 1.0 + ((i * 5) % 9) * 0.45;
        dummy.position.set(x, h / 2, z);
        dummy.scale.set(1.2, h, 1.2);
        dummy.updateMatrix();
        buildings.setMatrixAt(i, dummy.matrix);
      }
      buildings.instanceMatrix.needsUpdate = true;
      scene.add(buildings);

      const startPos = new THREE.Vector3(-6.2, 0.25, -1.2);
      const endPos = new THREE.Vector3(6.2, 0.25, 1.2);
      const mid1 = new THREE.Vector3(-2.1, 1.65, 2.2);
      const mid2 = new THREE.Vector3(2.4, 1.35, -1.8);
      const routeCurve = new THREE.CatmullRomCurve3([startPos, mid1, mid2, endPos]);

      scene.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(routeCurve, 64, 0.08, 12, false),
          new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.72 })
        )
      );

      const groundPts = routeCurve.getPoints(64).map((p) => new THREE.Vector3(p.x, 0.04, p.z));
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(groundPts),
          new THREE.LineBasicMaterial({ color: 0x22d3a6, transparent: true, opacity: 0.55 })
        )
      );

      const kitchenBeacon = new THREE.Group();
      kitchenBeacon.position.copy(startPos);
      const kCol = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.28, 2.6, 16),
        new THREE.MeshStandardMaterial({
          color: 0xff6b2c,
          emissive: 0xff6b2c,
          emissiveIntensity: 0.6,
        })
      );
      kCol.position.y = 1.2;
      const kRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.65, 0.03, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0xff6b2c })
      );
      kRing.rotation.x = Math.PI / 2;
      kitchenBeacon.add(kCol, kRing);
      scene.add(kitchenBeacon);

      const destBeacon = new THREE.Group();
      destBeacon.position.copy(endPos);
      const dCol = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.26, 2.8, 16),
        new THREE.MeshStandardMaterial({
          color: 0x22d3a6,
          emissive: 0x22d3a6,
          emissiveIntensity: 0.65,
        })
      );
      dCol.position.y = 1.3;
      const dRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.035, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0x22d3a6 })
      );
      dRing.rotation.x = Math.PI / 2;
      destBeacon.add(dCol, dRing);
      scene.add(destBeacon);

      const courierPod = new THREE.Group();
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.38, 1.05),
        new THREE.MeshStandardMaterial({ color: 0xf5f1e8, metalness: 0.5, roughness: 0.25 })
      );
      const vaultCube = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.44, 0.56),
        new THREE.MeshStandardMaterial({
          color: order.targetTempC >= 30 ? 0xff6b2c : 0x3b82f6,
          emissive: order.targetTempC >= 30 ? 0xff6b2c : 0x3b82f6,
          emissiveIntensity: 0.45,
          roughness: 0.2,
        })
      );
      vaultCube.position.set(0, 0.36, -0.15);
      const scanRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.88, 0.028, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0x22d3a6, transparent: true, opacity: 0.85 })
      );
      scanRing.rotation.x = Math.PI / 2;
      courierPod.add(chassis, vaultCube, scanRing);
      scene.add(courierPod);

      const baseProgress = Math.max(0.03, Math.min(1, order.progressPct / 100));
      let currentT = baseProgress;

      updateScene = (dt, elapsed) => {
        const scrubOverride = scrubRef.current;
        const targetProgress =
          scrubOverride !== null
            ? Math.max(0.02, Math.min(1, scrubOverride / 100))
            : baseProgress;
        const isMoving =
          scrubOverride === null &&
          ["PICKED_UP", "IN_TRANSIT", "ARRIVING"].includes(order.status);
        const liveTarget = isMoving
          ? Math.min(0.98, targetProgress + Math.sin(elapsed * 0.45) * 0.018)
          : targetProgress;
        currentT += (liveTarget - currentT) * Math.min(1, dt * 6);

        const pos = routeCurve.getPointAt(Math.max(0, Math.min(1, currentT)));
        const tan = routeCurve.getTangentAt(Math.max(0, Math.min(1, currentT)));
        courierPod.position.copy(pos);
        courierPod.lookAt(pos.clone().add(tan));
        scanRing.scale.setScalar(1 + Math.sin(elapsed * 4) * 0.12);
        dRing.scale.setScalar(1 + Math.cos(elapsed * 3) * 0.14);

        const preset = presetRef.current;
        if (preset === "follow") {
          const desiredPos = pos.clone().add(new THREE.Vector3(-2.8, 2.5, 3.8));
          camera.position.lerp(desiredPos, dt * 3.5);
          controls.target.lerp(pos, dt * 4.5);
        } else if (preset === "dropzone") {
          const desiredPos = endPos.clone().add(new THREE.Vector3(2.2, 3.2, 4.2));
          camera.position.lerp(desiredPos, dt * 3.5);
          controls.target.lerp(endPos, dt * 4.5);
        }
      };
    } else if (viewMode === "thermal_graph") {
      initialPos.set(7.2, 6.2, 8.8);
      initialTarget.set(0, 1.5, 0);
      hasContinuousAnim = false;

      const pts =
        order.telemetryPoints.length > 0
          ? order.telemetryPoints
          : [
              {
                id: "fallback",
                orderId: order.id,
                seq: 1,
                progressPct: 0,
                lat: order.kitchenLat,
                lng: order.kitchenLng,
                altitudeM: 11,
                speedKmh: 0,
                tempC: order.currentTempC,
                humidityPct: 42,
                tiltDeg: 0.4,
                gForce: 1.0,
                recordedAt: order.createdAt,
              },
            ];

      const isHot = order.targetTempC >= 30;
      const maxTempScale = isHot ? 85 : 15;
      const count = pts.length;
      const span = Math.max(6, count * 0.9);

      const barGroup = new THREE.Group();
      const tempRibbonPts: THREE.Vector3[] = [];
      const tiltRibbonPts: THREE.Vector3[] = [];

      pts.forEach((pt, idx) => {
        const x = count === 1 ? 0 : (idx / (count - 1) - 0.5) * span;
        const tempH = Math.max(0.35, (pt.tempC / maxTempScale) * 4.2);
        const tiltH = Math.max(0.25, Math.min(3.5, pt.tiltDeg * 0.85));
        const speedH = Math.max(0.2, Math.min(3.5, (pt.speedKmh / 40) * 3.2));

        const tBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, tempH, 0.42),
          new THREE.MeshStandardMaterial({
            color: isHot ? 0xff6b2c : 0x3b82f6,
            emissive: isHot ? 0xff6b2c : 0x3b82f6,
            emissiveIntensity: 0.35,
            roughness: 0.25,
          })
        );
        tBar.position.set(x, tempH / 2, 1.6);
        barGroup.add(tBar);
        tempRibbonPts.push(new THREE.Vector3(x, tempH + 0.08, 1.6));

        const gBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, tiltH, 0.42),
          new THREE.MeshStandardMaterial({
            color: pt.tiltDeg < 3.5 ? 0x22d3a6 : 0xf5b942,
            emissive: pt.tiltDeg < 3.5 ? 0x22d3a6 : 0xf5b942,
            emissiveIntensity: 0.35,
            roughness: 0.25,
          })
        );
        gBar.position.set(x, tiltH / 2, 0);
        barGroup.add(gBar);
        tiltRibbonPts.push(new THREE.Vector3(x, tiltH + 0.08, 0));

        const sBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, speedH, 0.42),
          new THREE.MeshStandardMaterial({
            color: 0xa855f7,
            emissive: 0xa855f7,
            emissiveIntensity: 0.28,
            roughness: 0.3,
          })
        );
        sBar.position.set(x, speedH / 2, -1.6);
        barGroup.add(sBar);
      });

      if (tempRibbonPts.length >= 2) {
        scene.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(tempRibbonPts),
            new THREE.LineBasicMaterial({ color: 0xf5f1e8 })
          )
        );
        scene.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(tiltRibbonPts),
            new THREE.LineBasicMaterial({ color: 0x22d3a6 })
          )
        );
      }

      const targetPlaneY = Math.max(0.35, (order.targetTempC / maxTempScale) * 4.2);
      const targetSheet = new THREE.Mesh(
        new THREE.PlaneGeometry(span + 1.5, 1.4),
        new THREE.MeshBasicMaterial({
          color: 0x22d3a6,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
        })
      );
      targetSheet.rotation.x = Math.PI / 2;
      targetSheet.position.set(0, targetPlaneY, 1.6);
      scene.add(targetSheet, barGroup);
    } else if (viewMode === "kitchen_seal") {
      initialPos.set(3.1, 2.7, 3.9);
      initialTarget.set(0, 0.35, 0);

      const dishRoot = new THREE.Group();
      dishRoot.scale.setScalar(0.82);
      dishRoot.position.y = 0.25;
      scene.add(dishRoot);
      scene.add(createContactShadowMesh(2.4, -0.21));

      const loader = new GLTFLoader();
      loader.loadAsync(getDishModelGlbUrl(primaryModel)).then(
        (gltf) => {
          if (cancelled) {
            disposeObject3D(gltf.scene);
            return;
          }
          dishRoot.add(gltf.scene);
          requestRenderRef.current?.();
        },
        () => {
          // Non-fatal: vault & clasp still remain visible
        }
      );

      const isSealed = [
        "QUALITY_SEALED",
        "PICKED_UP",
        "IN_TRANSIT",
        "ARRIVING",
        "DELIVERED",
      ].includes(order.status);

      const vaultGrp = new THREE.Group();
      const baseTray = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.16, 2.6),
        new THREE.MeshStandardMaterial({ color: 0x181c26, metalness: 0.7, roughness: 0.25 })
      );
      baseTray.position.y = -0.3;

      const glassDome = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 1.85, 2.4),
        new THREE.MeshPhysicalMaterial({
          color: isSealed ? 0x22d3a6 : 0xff6b2c,
          transparent: true,
          opacity: 0.14,
          roughness: 0.08,
          clearcoat: 1.0,
        })
      );
      glassDome.position.y = 0.65;

      const wireframeEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(2.44, 1.89, 2.44)),
        new THREE.LineBasicMaterial({ color: isSealed ? 0x22d3a6 : 0xff6b2c })
      );
      wireframeEdges.position.y = 0.65;

      const sealClasp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.12, 24),
        new THREE.MeshStandardMaterial({
          color: isSealed ? 0x22d3a6 : 0xf5b942,
          emissive: isSealed ? 0x22d3a6 : 0xf5b942,
          emissiveIntensity: 0.7,
          metalness: 0.6,
          roughness: 0.2,
        })
      );
      sealClasp.position.y = isSealed ? 1.62 : 2.15;

      vaultGrp.add(baseTray, glassDome, wireframeEdges, sealClasp);
      scene.add(vaultGrp);

      updateScene = (dt, elapsed) => {
        dishRoot.rotation.y += dt * 0.4;
        sealClasp.rotation.y += dt * 1.1;
        if (!isSealed) {
          sealClasp.position.y = 2.05 + Math.sin(elapsed * 2.4) * 0.12;
        }
      };
    } else {
      initialPos.set(3.8, 3.2, 4.6);
      initialTarget.set(0, 0.55, 0);

      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(5.4, 0.25, 4.4),
        new THREE.MeshStandardMaterial({ color: 0x1c212c, roughness: 0.75 })
      );
      slab.position.y = -0.12;
      const mat = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 0.05, 1.5),
        new THREE.MeshStandardMaterial({ color: 0x2e2924, roughness: 0.95 })
      );
      mat.position.set(0, 0.03, 0.2);

      const backWall = new THREE.Mesh(
        new THREE.BoxGeometry(5.4, 3.4, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x12151d, roughness: 0.8 })
      );
      backWall.position.set(0, 1.55, -2.1);

      const door = new THREE.Mesh(
        new THREE.BoxGeometry(1.75, 2.85, 0.12),
        new THREE.MeshStandardMaterial({
          color: order.dropZoneType === "smart_locker" ? 0x1e293b : 0x3b2618,
          roughness: 0.45,
          metalness: order.dropZoneType === "smart_locker" ? 0.65 : 0.1,
        })
      );
      door.position.set(0, 1.42, -1.94);
      scene.add(slab, mat, backWall, door);

      const offsetX = order.podSummary?.placementOffsetMeters?.[0] ?? 0.3;
      const offsetZ = order.podSummary?.placementOffsetMeters?.[1] ?? 0.15;

      const parcel = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.56, 0.72),
        new THREE.MeshStandardMaterial({ color: 0x202531, roughness: 0.35, metalness: 0.4 })
      );
      parcel.position.set(offsetX, 0.33, offsetZ);

      const strap = new THREE.Mesh(
        new THREE.BoxGeometry(0.97, 0.08, 0.14),
        new THREE.MeshStandardMaterial({
          color: 0xff6b2c,
          emissive: 0xff6b2c,
          emissiveIntensity: 0.4,
        })
      );
      strap.position.set(offsetX, 0.62, offsetZ);

      const lidarBox = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.16, 0.76, 0.92)),
        new THREE.LineBasicMaterial({ color: 0x22d3a6 })
      );
      lidarBox.position.set(offsetX, 0.38, offsetZ);

      const laserPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 2.2),
        new THREE.MeshBasicMaterial({
          color: 0x22d3a6,
          transparent: true,
          opacity: 0.2,
          side: THREE.DoubleSide,
        })
      );
      laserPlane.rotation.x = Math.PI / 2;
      laserPlane.position.set(offsetX, 0.1, offsetZ);

      scene.add(parcel, strap, lidarBox, laserPlane);
      scene.add(createContactShadowMesh(2.0, 0.055));

      updateScene = (_dt, elapsed) => {
        laserPlane.position.y = 0.08 + ((elapsed * 0.45) % 0.85);
        const lMat = laserPlane.material as THREE.MeshBasicMaterial;
        lMat.opacity = 0.12 + Math.sin(elapsed * 5) * 0.08;
      };
    }

    camera.position.copy(initialPos);
    controls.target.copy(initialTarget);
    controls.update();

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
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      updateScene(dt, elapsed);
      const controlsChanged = controls.update();
      renderer.render(scene, camera);

      if (dirtyFrames > 0) dirtyFrames -= 1;

      const keepLooping =
        (!prefersReducedMotion && hasContinuousAnim) ||
        controlsChanged ||
        dirtyFrames > 0;
      if (keepLooping) {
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
  }, [uid, order, viewMode, primaryModel, evicted, mountRevision]);

  if (webglFailed) {
    return (
      <div
        role="region"
        aria-label={`Order evidence summary for ${order.id}`}
        className={`${heightClass} w-full relative overflow-hidden rounded-2xl border border-white/10 bg-[#0d1017] flex flex-col items-center justify-center p-6 text-center`}
      >
        <Image
          src={posterUrl}
          alt={`${order.id} evidence poster`}
          fill
          sizes="(max-width: 768px) 100vw, 60vw"
          className="object-cover opacity-35"
        />
        <div className="relative z-10 space-y-2 max-w-md rounded-2xl bg-[#08090c]/85 px-5 py-4 border border-white/15">
          <span className="text-xs font-mono-tech uppercase tracking-widest text-[#22d3a6]">
            3D Evidence Mode: {viewMode}
          </span>
          <p className="text-sm text-[#f5f1e8]">
            {sceneSummary}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`${heightClass} w-full relative overflow-hidden rounded-2xl bg-[#090b10]`}>
      <p id={descId} className="sr-only">
        {`${sceneSummary} Use arrow keys to orbit, plus and minus to zoom, 0 to reset view.`}
      </p>

      {evicted ? (
        <div className="h-full w-full relative flex flex-col items-center justify-center p-6 text-center gap-3 border border-white/10 rounded-2xl">
          <Image
            src={posterUrl}
            alt={`${order.id} evidence poster`}
            fill
            sizes="(max-width: 768px) 100vw, 60vw"
            className="object-cover opacity-30"
          />
          <div className="relative z-10 space-y-3 rounded-2xl bg-[#08090c]/90 px-5 py-4 border border-white/15 max-w-lg">
            <p className="text-xs font-mono-tech text-[#b7b3a8]">{sceneSummary}</p>
            <button
              type="button"
              onClick={() => {
                setEvicted(false);
                setMountRevision((v) => v + 1);
              }}
              className="min-h-[36px] rounded-xl bg-[#ff6b2c] px-4 py-1.5 text-xs font-semibold text-[#08090c] cursor-pointer"
            >
              Reactivate 3D Evidence Viewport
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={containerRef}
          tabIndex={0}
          role="region"
          aria-label={`3D order visualistic evidence: ${viewMode}`}
          aria-describedby={descId}
          className="h-full w-full cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[#22d3a6]"
        />
      )}
    </div>
  );
}
