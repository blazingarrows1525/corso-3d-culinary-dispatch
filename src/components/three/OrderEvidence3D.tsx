"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { OrderRecord } from "@/lib/types";
import { buildProceduralDish } from "./dish-builders";
import { createSafeRenderer, disposeObject3D } from "./webgl-utils";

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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const presetRef = useRef<RouteCameraPreset>(cameraPreset);
  const scrubRef = useRef<number | null>(scrubProgressPct);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    presetRef.current = cameraPreset;
  }, [cameraPreset]);

  useEffect(() => {
    scrubRef.current = scrubProgressPct;
  }, [scrubProgressPct]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = createSafeRenderer(container, { alpha: false });
    if (!renderer) {
      setWebglFailed(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090b10);
    scene.fog = new THREE.FogExp2(0x090b10, 0.025);

    const camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      120
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.55));
    const dirLight = new THREE.DirectionalLight(0xfff5e8, 1.9);
    dirLight.position.set(10, 16, 10);
    dirLight.castShadow = true;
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
    ground.receiveShadow = true;
    scene.add(ground);

    let updateScene: (dt: number, elapsed: number) => void = () => {};

    // =========================================================
    // MODE 1: 3D LIVE URBAN ROUTE & COURIER TELEMETRY TWIN
    // =========================================================
    if (viewMode === "route") {
      camera.position.set(0, 9.5, 13.5);
      controls.target.set(0, 0.8, 0);

      // Architectural district buildings around route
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
        // Keep central route corridor clear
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

      // Glowing route tube
      const tubeGeo = new THREE.TubeGeometry(routeCurve, 64, 0.08, 12, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: 0x3b82f6,
        transparent: true,
        opacity: 0.72,
      });
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));

      // Ground shadow path
      const groundPts = routeCurve.getPoints(64).map((p) => new THREE.Vector3(p.x, 0.04, p.z));
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(groundPts),
          new THREE.LineBasicMaterial({ color: 0x22d3a6, transparent: true, opacity: 0.55 })
        )
      );

      // Origin Kitchen Beacon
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

      // Destination Drop Beacon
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

      // Articulated Courier Thermal Pod
      const courierPod = new THREE.Group();
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.38, 1.05),
        new THREE.MeshStandardMaterial({
          color: 0xf5f1e8,
          metalness: 0.5,
          roughness: 0.25,
        })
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
    }

    // =========================================================
    // MODE 2: 3D THERMAL, TILT & SPEED TELEMETRY MATRIX
    // =========================================================
    else if (viewMode === "thermal_graph") {
      camera.position.set(7.2, 6.2, 8.8);
      controls.target.set(0, 1.5, 0);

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

        // Row 1 (front, z = 1.6): Core Temperature Pillar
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

        // Row 2 (mid, z = 0): Gyroscopic Tilt Stability Pillar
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

        // Row 3 (back, z = -1.6): Velocity Vector Pillar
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

      // Connecting 3D telemetry curve ribbons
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

      // Target Temperature Reference Plane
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
      scene.add(targetSheet);
      scene.add(barGroup);

      updateScene = (_dt, elapsed) => {
        barGroup.position.y = Math.sin(elapsed * 1.4) * 0.03;
      };
    }

    // =========================================================
    // MODE 3: 3D KITCHEN PREP & SMART TAMPER VAULT TWIN
    // =========================================================
    else if (viewMode === "kitchen_seal") {
      camera.position.set(3.1, 2.7, 3.9);
      controls.target.set(0, 0.35, 0);

      const primaryItem = order.items[0];
      const dish = buildProceduralDish(primaryItem?.model3dType || "ramen", {
        steamIntensity: order.targetTempC >= 30 ? 0.85 : 0.1,
      });
      dish.group.scale.setScalar(0.82);
      dish.group.position.y = 0.25;
      scene.add(dish.group);

      const isSealed = [
        "QUALITY_SEALED",
        "PICKED_UP",
        "IN_TRANSIT",
        "ARRIVING",
        "DELIVERED",
      ].includes(order.status);

      // Translucent Smart Thermal Vault Crate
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

      // Smart NFC Seal Clasp on top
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
        dish.group.rotation.y += dt * 0.4;
        if (dish.steam) dish.steam.update(dt, order.targetTempC >= 30 ? 0.8 : 0.1);
        sealClasp.rotation.y += dt * 1.1;
        if (!isSealed) {
          sealClasp.position.y = 2.05 + Math.sin(elapsed * 2.4) * 0.12;
        }
      };
    }

    // =========================================================
    // MODE 4: 3D LIDAR DROP-ZONE PROOF-OF-DELIVERY EVIDENCE
    // =========================================================
    else {
      camera.position.set(3.8, 3.2, 4.6);
      controls.target.set(0, 0.55, 0);

      // Architectural Porch / Lobby Floor Slab + Back Wall & Door Frame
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

      // Sealed Delivered CORSO Thermal Parcel
      const offsetX = order.podSummary?.placementOffsetMeters?.[0] ?? 0.3;
      const offsetZ = order.podSummary?.placementOffsetMeters?.[1] ?? 0.15;

      const parcel = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.56, 0.72),
        new THREE.MeshStandardMaterial({
          color: 0x202531,
          roughness: 0.35,
          metalness: 0.4,
        })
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

      // 3D LiDAR Calibrated Bounding Box Wireframe
      const lidarBox = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.16, 0.76, 0.92)),
        new THREE.LineBasicMaterial({ color: 0x22d3a6 })
      );
      lidarBox.position.set(offsetX, 0.38, offsetZ);

      // Sweeping LiDAR Scan Laser Plane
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

      updateScene = (_dt, elapsed) => {
        laserPlane.position.y = 0.08 + ((elapsed * 0.45) % 0.85);
        const lMat = laserPlane.material as THREE.MeshBasicMaterial;
        lMat.opacity = 0.12 + Math.sin(elapsed * 5) * 0.08;
      };
    }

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

      updateScene(dt, elapsed);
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
  }, [order, viewMode]);

  if (webglFailed) {
    return (
      <div
        className={`${heightClass} w-full rounded-2xl border border-white/10 bg-[#0d1017] flex flex-col items-center justify-center p-6 text-center`}
      >
        <span className="text-xs font-mono-tech uppercase tracking-widest text-[#22d3a6]">
          3D Evidence Mode: {viewMode}
        </span>
        <p className="mt-2 text-sm text-[#b7b3a8]">
          Order {order.id} • {order.status} • {order.currentTempC}°C
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${heightClass} w-full relative overflow-hidden rounded-2xl cursor-grab active:cursor-grabbing`}
      aria-label={`3D order visualistic evidence: ${viewMode}`}
    />
  );
}
