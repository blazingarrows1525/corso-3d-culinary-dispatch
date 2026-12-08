"use client";

import dynamic from "next/dynamic";
import { ThermalPourGauge } from "@/components/orders/ThermalPourGauge";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Box,
  BrainCircuit,
  CheckCircle2,
  Download,
  Headphones,
  KeyRound,
  Loader2,
  Lock,
  Play,
  Radio,
  RotateCcw,
  ShieldCheck,
  Star,
  Thermometer,
  Truck,
  XCircle,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type {
  Evidence3DViewMode,
  RouteCameraPreset,
} from "@/components/three/OrderEvidence3D";
import type { OrderRecord, OrderStatus } from "@/lib/types";

const LazyOrderEvidence3D = dynamic(
  () => import("@/components/three/OrderEvidence3D").then((m) => m.OrderEvidence3D),
  {
    ssr: false,
    loading: () => (
      <div className="h-[360px] sm:h-[430px] w-full rounded-2xl border border-white/10 bg-[#090b10] flex items-center justify-center font-mono-tech text-xs text-[#22d3a6]">
        Loading 3D Visualistic Evidence...
      </div>
    ),
  }
);

const PIPELINE: OrderStatus[] = [
  "PLACED",
  "CONFIRMED",
  "PREPARING",
  "QUALITY_SEALED",
  "PICKED_UP",
  "IN_TRANSIT",
  "ARRIVING",
  "DELIVERED",
];

function defaultViewForStatus(status: OrderStatus): Evidence3DViewMode {
  if (["PLACED", "CONFIRMED", "PREPARING", "QUALITY_SEALED"].includes(status)) {
    return "kitchen_seal";
  }
  if (status === "DELIVERED") return "pod_dropzone";
  return "route";
}

export default function OrderTrackerPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id || "";
  const { user, refreshUser, openConcierge } = useCorso();

  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loadedOrderKey, setLoadedOrderKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<Evidence3DViewMode>("route");
  const [userPickedView, setUserPickedView] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<RouteCameraPreset>("overview");
  const [simulating, setSimulating] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [chainReport, setChainReport] = useState<{
    chainValid: boolean;
    nodeCount: number;
    verifiedAt: string;
  } | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [mlSummary, setMlSummary] = useState<{
    predictedArrivalTempC: number;
    predictedThermalDriftC: number;
    delayRiskProbability: number;
    anomalyScore: number;
    overallGateDecision: "PASS" | "WARN" | "BLOCK";
  } | null>(null);

  const currentKey = user && orderId ? `${user.id}:${orderId}` : null;
  const loading = Boolean(currentKey) && loadedOrderKey !== currentKey;

  useEffect(() => {
    if (!orderId || !user) return;
    let active = true;
    const key = `${user.id}:${orderId}`;
    fetch(`/api/orders/${orderId}`, { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          setError(data.error || "Unable to load order");
          setOrder(null);
        } else {
          setOrder(data.order);
          if (!userPickedView) {
            setViewMode(defaultViewForStatus(data.order.status));
          }
          setError(null);
        }
      })
      .finally(() => {
        if (active) setLoadedOrderKey(key);
      });
    return () => {
      active = false;
    };
  }, [orderId, user, userPickedView]);

  // Live ML Gate Inference Badge synced to latest order telemetry
  useEffect(() => {
    if (!order) return;
    let active = true;
    const latest = order.telemetryPoints[order.telemetryPoints.length - 1];
    const distName =
      (["Flatiron", "SoHo", "Tribeca", "Chelsea", "Greenwich"].find((d) =>
        order.restaurantDistrict.includes(d)
      ) as "Flatiron" | "SoHo" | "Tribeca" | "Chelsea" | "Greenwich") || "SoHo";
    fetch("/api/ml/gates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetTempC: order.targetTempC,
        distanceKm: 2.6,
        courierSpeedKmh: latest?.speedKmh || 24,
        ambientTempC: 18,
        thermalVaultUpgrade: order.thermalVaultFeeCents >= 199,
        prepWaitMin: 6,
        maxTiltDeg: latest?.tiltDeg || 1.1,
        gForcePeak: latest?.gForce || 1.04,
        district: distName,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.inference) {
          setMlSummary(json.inference);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [order]);

  // Real-time SSE telemetry subscription
  useEffect(() => {
    if (!user || !orderId) return;
    const es = new EventSource(`/api/orders/${orderId}/stream`);
    es.addEventListener("order", (ev) => {
      try {
        const updated = JSON.parse((ev as MessageEvent).data) as OrderRecord;
        setOrder(updated);
        if (!userPickedView) {
          setViewMode(defaultViewForStatus(updated.status));
        }
      } catch {
        // ignore parse errors
      }
    });
    return () => es.close();
  }, [user, orderId, userPickedView]);

  const handleAdvanceStep = useCallback(async () => {
    if (!order || simulating) return;
    setSimulating(true);
    setActionBanner(null);
    try {
      const bodyPayload: Record<string, string> = {};
      if (order.status === "ARRIVING") {
        bodyPayload.otpInput = otpInput || order.deliveryOtp || "";
      }
      const res = await fetch(`/api/orders/${order.id}/simulate-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionBanner(data.error || "Could not advance stage");
        setAutoPlay(false);
      } else {
        setOrder(data.order);
        if (data.order.status === "DELIVERED") {
          setAutoPlay(false);
          setViewMode("pod_dropzone");
        }
      }
    } finally {
      setSimulating(false);
    }
  }, [order, simulating, otpInput]);

  useEffect(() => {
    if (!autoPlay || !order || order.status === "DELIVERED" || order.status === "CANCELLED") {
      return;
    }
    const timer = setTimeout(() => {
      handleAdvanceStep();
    }, 2600);
    return () => clearTimeout(timer);
  }, [autoPlay, order, handleAdvanceStep]);

  const handleVerifyChain = async () => {
    if (!order) return;
    const res = await fetch(`/api/orders/${order.id}/verify-chain`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setChainReport({
        chainValid: data.chainValid,
        nodeCount: data.nodeCount,
        verifiedAt: data.verifiedAt,
      });
    }
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    const res = await fetch(`/api/orders/${order.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setActionBanner(data.error || "Cancellation failed");
    } else {
      setOrder(data.order);
      setActionBanner("Order cancelled and refund initiated.");
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const res = await fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating, reviewComment: reviewText }),
    });
    const data = await res.json();
    if (res.ok) {
      setOrder(data.order);
      setActionBanner("Thank you! Verified delivery rating recorded.");
    }
  };

  const handleDownloadCertificate = () => {
    if (!order) return;
    const cert = {
      certificateType: "CORSO_3D_CUSTODY_AND_POD_CERTIFICATE",
      orderId: order.id,
      restaurant: order.restaurantName,
      status: order.status,
      sealCode: order.sealCode,
      sealIntact: order.sealIntact,
      targetTempC: order.targetTempC,
      finalTempC: order.currentTempC,
      chainVerified: order.chainVerified,
      podSummary: order.podSummary,
      evidenceEvents: order.evidenceEvents,
      telemetryPoints: order.telemetryPoints,
    };
    const blob = new Blob([JSON.stringify(cert, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${order.id}-custody-certificate.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDemoCustomerLogin = async () => {
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "customer" }),
    });
    if (res.ok) {
      await refreshUser();
    }
  };

  // Compute SVG telemetry sparklines
  const sparkPaths = useMemo(() => {
    if (!order || order.telemetryPoints.length === 0) {
      return { tempPath: "", tiltPath: "" };
    }
    const pts = order.telemetryPoints;
    const w = 320;
    const h = 76;
    const temps = pts.map((p) => p.tempC);
    const minT = Math.min(...temps, order.targetTempC) - 2;
    const maxT = Math.max(...temps, order.targetTempC) + 2;
    const rangeT = Math.max(1, maxT - minT);

    const tempPath = pts
      .map((p, idx) => {
        const x = pts.length === 1 ? w / 2 : (idx / (pts.length - 1)) * w;
        const y = h - ((p.tempC - minT) / rangeT) * (h - 16) - 8;
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    const tiltPath = pts
      .map((p, idx) => {
        const x = pts.length === 1 ? w / 2 : (idx / (pts.length - 1)) * w;
        const y = h - (Math.min(5, p.tiltDeg) / 5) * (h - 16) - 8;
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    return { tempPath, tiltPath };
  }, [order]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-5">
        <div className="mx-auto w-fit rounded-2xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 p-4 text-[#22d3a6]">
          <Lock className="h-8 w-8" />
        </div>
        <h1 className="font-display text-3xl font-semibold text-[#f5f1e8]">
          Authenticated Order Telemetry & 3D Evidence
        </h1>
        <p className="text-sm text-[#b7b3a8]">
          Order routes, private delivery OTPs, and LiDAR drop-zone proofs are
          protected by strict IDOR ownership checks. Sign in to inspect{" "}
          <span className="font-mono-tech text-[#ff6b2c]">{orderId}</span>.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={handleDemoCustomerLogin}
            className="rounded-xl bg-[#ff6b2c] px-5 py-3 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[44px] cursor-pointer"
          >
            1-Click Sandboxed Demo Customer
          </button>
          <Link
            href="/auth"
            className="rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-medium text-[#f5f1e8]"
          >
            Sign In with Other Role
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 flex items-center justify-center text-sm text-[#b7b3a8]">
        <Loader2 className="h-5 w-5 animate-spin mr-2 text-[#ff6b2c]" />
        Decrypting 3D order twin and verifying SHA-256 chain...
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-semibold text-[#ef4444]">
          {error || "Order Not Found"}
        </h1>
        <Link
          href="/orders"
          className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm text-[#f5f1e8]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>View Your Orders</span>
        </Link>
      </div>
    );
  }

  const stageIdx = PIPELINE.indexOf(order.status);
  const latestTel = order.telemetryPoints[order.telemetryPoints.length - 1];
  const scrubbedPoint =
    scrubIdx !== null && order.telemetryPoints[scrubIdx]
      ? order.telemetryPoints[scrubIdx]
      : null;
  const scrubProgressPct = scrubbedPoint ? scrubbedPoint.progressPct : null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {/* Breadcrumb & Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/orders"
            className="inline-flex items-center gap-1.5 text-xs text-[#b7b3a8] hover:text-white mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All Orders</span>
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#f5f1e8]">
              {order.id}
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22d3a6]/45 bg-[#22d3a6]/12 px-3 py-1 font-mono-tech text-xs font-semibold text-[#22d3a6]">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              {order.status}
            </span>
            <span className="font-mono-tech text-xs text-[#b7b3a8]">
              {order.restaurantName} • {order.restaurantDistrict}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadCertificate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-medium text-[#f5f1e8] hover:bg-white/10 min-h-[42px] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#22d3a6]" />
            <span>Export Proof JSON</span>
          </button>
          <button
            type="button"
            onClick={() => openConcierge("human")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/12 px-3.5 py-2.5 text-xs font-semibold text-[#22d3a6] hover:bg-[#22d3a6]/20 min-h-[42px] cursor-pointer"
          >
            <Headphones className="h-3.5 w-3.5" />
            <span>Human Support</span>
          </button>
          {["PLACED", "CONFIRMED", "PREPARING", "QUALITY_SEALED"].includes(
            order.status
          ) && (
            <button
              type="button"
              onClick={handleCancelOrder}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 px-3.5 py-2.5 text-xs font-medium text-[#ef4444] hover:bg-[#ef4444]/20 min-h-[42px] cursor-pointer"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Cancel Order</span>
            </button>
          )}
        </div>
      </div>

      {/* Stage Stepper */}
      {order.status !== "CANCELLED" && (
        <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            {PIPELINE.map((st, idx) => {
              const done = stageIdx >= idx;
              const current = stageIdx === idx;
              return (
                <div key={st} className="flex flex-col items-center text-center gap-1.5 min-w-0">
                  <div
                    className={`h-2.5 w-full rounded-full transition-colors ${
                      done
                        ? current
                          ? "bg-[#ff6b2c]"
                          : "bg-[#22d3a6]"
                        : "bg-white/10"
                    }`}
                  />
                  <span
                    className={`font-mono-tech text-[9px] sm:text-[10px] tracking-wider leading-tight ${
                      current
                        ? "text-[#ff6b2c] font-bold"
                        : done
                          ? "text-[#22d3a6]"
                          : "text-[#b0aca0]"
                    }`}
                  >
                    {st.replace("_", " ")}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pour Scroll on live data: liquid level = route progress */}
      <ThermalPourGauge
        progressPct={order.progressPct}
        currentTempC={order.currentTempC}
        targetTempC={order.targetTempC}
        status={order.status}
        etaMinutes={order.estimatedMinutesLeft}
      />

      {/* KPI Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
          <div className="text-[10px] font-mono-tech uppercase text-[#b0aca0]">
            ETA Countdown
          </div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-[#f5f1e8]">
            {order.status === "DELIVERED"
              ? "Delivered"
              : order.status === "CANCELLED"
                ? "Cancelled"
                : `${order.estimatedMinutesLeft} min`}
          </div>
          <div className="text-[11px] text-[#22d3a6]">
            {order.progressPct}% route done
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
          <div className="text-[10px] font-mono-tech uppercase text-[#b0aca0]">
            Thermal Chamber
          </div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-[#ff6b2c]">
            {order.currentTempC}°C
          </div>
          <div className="text-[11px] text-[#b7b3a8]">
            Target {order.targetTempC}°C
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
          <div className="text-[10px] font-mono-tech uppercase text-[#b0aca0]">
            Gyro Stability
          </div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-[#22d3a6]">
            {latestTel ? `${latestTel.tiltDeg}°` : "0.2°"}
          </div>
          <div className="text-[11px] text-[#b7b3a8]">
            {latestTel ? `${latestTel.gForce}G • Level` : "Zero Spill"}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
          <div className="text-[10px] font-mono-tech uppercase text-[#b0aca0]">
            NFC Smart Seal
          </div>
          <div className="mt-1 font-mono-tech text-base font-bold text-[#f5f1e8]">
            {order.sealCode}
          </div>
          <div className="text-[11px] text-[#22d3a6]">
            {order.sealIntact ? "Tamper Intact" : "Alert"}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
          <div className="text-[10px] font-mono-tech uppercase text-[#b0aca0]">
            Crypto Chain
          </div>
          <div className="mt-1 font-mono-tech text-base font-bold text-[#22d3a6]">
            {order.chainVerified ? "VERIFIED" : "CHECK"}
          </div>
          <div className="text-[11px] text-[#b7b3a8]">
            {order.evidenceEvents.length} SHA-256 nodes
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
          <div className="text-[10px] font-mono-tech uppercase text-[#b0aca0]">
            Private Delivery PIN
          </div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-[#f5b942]">
            {order.deliveryOtp ?? "LOCKED"}
          </div>
          <div className="text-[11px] text-[#b7b3a8]">
            {order.otpVerified ? "OTP Verified ✓" : "Share at hand-off"}
          </div>
        </div>
      </div>

      {/* Live ML Gate Prediction Strip */}
      {mlSummary && (
        <div
          data-testid="order-ml-summary"
          className="rounded-2xl border border-[#22d3a6]/30 bg-[#0f141c] p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#22d3a6]/15 text-[#22d3a6]">
              <BrainCircuit className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#22d3a6] font-semibold">
                  ML Ensemble Dispatch Verdict: {mlSummary.overallGateDecision}
                </span>
              </div>
              <p className="text-xs text-[#b7b3a8]">
                Predicted Arrival <strong className="text-[#f5f1e8]">{mlSummary.predictedArrivalTempC}°C</strong>{" "}
                (Δ {mlSummary.predictedThermalDriftC}°C) • Late SLA Risk{" "}
                <strong className="text-[#f5f1e8]">
                  {(mlSummary.delayRiskProbability * 100).toFixed(1)}%
                </strong>{" "}
                • IsoForest Score{" "}
                <strong className="text-[#f5f1e8]">
                  {mlSummary.anomalyScore.toFixed(3)}
                </strong>
              </p>
            </div>
          </div>
          <Link
            href="/ml-gates"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 px-3 py-2 font-mono-tech text-[11px] text-[#22d3a6] hover:bg-[#22d3a6]/20 min-h-[38px]"
          >
            <span>Inspect 6 ML Gates →</span>
          </Link>
        </div>
      )}

      {/* Main 3D Evidence Stage + Live Simulation Controls */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 min-w-0 rounded-3xl border border-white/12 bg-[#0d1017] p-4 sm:p-5 space-y-4">
          {/* 4-Mode 3D Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "route", label: "3D Urban Route", icon: Truck },
                { id: "thermal_graph", label: "3D Thermal & Tilt Graph", icon: Activity },
                { id: "kitchen_seal", label: "3D Vault & Dish", icon: Lock },
                { id: "pod_dropzone", label: "3D LiDAR Drop-Zone", icon: Box },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = viewMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setUserPickedView(true);
                      setViewMode(tab.id as Evidence3DViewMode);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition min-h-[40px] cursor-pointer ${
                      active
                        ? "border-[#ff6b2c] bg-[#ff6b2c] text-[#08090c]"
                        : "border-white/12 bg-white/5 text-[#b7b3a8] hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {viewMode === "route" && (
              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-1">
                {(["overview", "follow", "dropzone"] as RouteCameraPreset[]).map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCameraPreset(preset)}
                      className={`min-h-[32px] rounded-lg px-2.5 py-1 font-mono-tech text-[10px] uppercase cursor-pointer ${
                        cameraPreset === preset
                          ? "bg-[#22d3a6] text-[#08090c] font-bold"
                          : "text-[#b7b3a8] hover:text-white"
                      }`}
                    >
                      {preset}
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {/* 3D WebGL Canvas */}
          <LazyOrderEvidence3D
            order={order}
            viewMode={viewMode}
            cameraPreset={cameraPreset}
            scrubProgressPct={scrubProgressPct}
            heightClass="h-[360px] sm:h-[430px]"
          />

          {/* Interactive 3D Telemetry Time-Travel Scrubber */}
          {order.telemetryPoints.length > 1 && (
            <div className="rounded-2xl border border-white/10 bg-[#121620] px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-mono-tech text-[11px] text-[#f5f1e8]">
                  <span className="text-[#ff6b2c]">3D Telemetry Time-Travel</span>
                  {scrubbedPoint ? (
                    <span className="rounded bg-[#ff6b2c]/15 px-2 py-0.5 text-[#ff6b2c]">
                      REPLAYING #{scrubbedPoint.seq} ({scrubbedPoint.progressPct}%) • {scrubbedPoint.tempC}°C • {scrubbedPoint.tiltDeg}° • {scrubbedPoint.speedKmh} km/h
                    </span>
                  ) : (
                    <span className="rounded bg-[#22d3a6]/15 px-2 py-0.5 text-[#22d3a6]">
                      LIVE SYNC ({order.progressPct}%)
                    </span>
                  )}
                </div>
                {scrubIdx !== null && (
                  <button
                    type="button"
                    onClick={() => setScrubIdx(null)}
                    className="min-h-[32px] rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 font-mono-tech text-[10px] text-[#22d3a6] hover:bg-white/10 cursor-pointer"
                  >
                    Return to Live Sync
                  </button>
                )}
              </div>
              <input
                type="range"
                data-testid="telemetry-scrubber"
                min={0}
                max={order.telemetryPoints.length - 1}
                step={1}
                value={scrubIdx ?? order.telemetryPoints.length - 1}
                onChange={(e) => setScrubIdx(Number(e.target.value))}
                aria-label="3D Telemetry Time-Travel Scrubber"
                className="w-full accent-[#22d3a6] cursor-pointer"
              />
            </div>
          )}

          {/* Live Demo Progression Bar (Admin or Sandbox Demo Orders only) */}
          {(order.isSandbox || user?.role === "admin") &&
            order.status !== "DELIVERED" &&
            order.status !== "CANCELLED" && (
            <div className="rounded-2xl border border-white/10 bg-[#131722] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6]">
                  Live Dispatch Twin Controls
                </div>
                <p className="text-xs text-[#b7b3a8]">
                  Advance stages in real time to observe 3D kitchen seal, route
                  movement, thermal bars, and mandatory 6-digit OTP LiDAR PoD.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {order.status === "ARRIVING" && (
                  <input
                    type="text"
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder={`6-digit PIN (${order.deliveryOtp || "******"})`}
                    className="w-36 rounded-xl border border-[#f5b942]/45 bg-black/40 px-3 py-2 font-mono-tech text-xs text-[#f5f1e8] focus:outline-none"
                  />
                )}
                <button
                  type="button"
                  onClick={handleAdvanceStep}
                  disabled={simulating}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff6b2c] px-4 py-2.5 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[42px] cursor-pointer"
                >
                  {simulating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  <span>Advance Next Stage</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAutoPlay((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium min-h-[42px] cursor-pointer ${
                    autoPlay
                      ? "border-[#22d3a6] bg-[#22d3a6]/15 text-[#22d3a6]"
                      : "border-white/15 bg-white/5 text-[#f5f1e8]"
                  }`}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{autoPlay ? "Pause Auto-Run" : "Auto-Run Pipeline"}</span>
                </button>
              </div>
            </div>
          )}

          {actionBanner && (
            <div className="rounded-xl border border-[#22d3a6]/35 bg-[#22d3a6]/10 px-4 py-2.5 text-xs text-[#22d3a6]">
              {actionBanner}
            </div>
          )}

          {/* Crisp Telemetry Sparklines */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#12151e] p-4">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#f5f1e8]">
                  <Thermometer className="h-3.5 w-3.5 text-[#ff6b2c]" />
                  Thermal Curve (°C)
                </span>
                <span className="font-mono-tech text-[#ff6b2c]">
                  Now {order.currentTempC}°C
                </span>
              </div>
              <svg viewBox="0 0 320 76" className="w-full h-16 overflow-visible">
                <path
                  d={sparkPaths.tempPath}
                  fill="none"
                  stroke="#ff6b2c"
                  strokeWidth="2.5"
                />
              </svg>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#12151e] p-4">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#f5f1e8]">
                  <Activity className="h-3.5 w-3.5 text-[#22d3a6]" />
                  Gyroscopic Tilt Stability (°)
                </span>
                <span className="font-mono-tech text-[#22d3a6]">
                  Max{" "}
                  {Math.max(
                    ...order.telemetryPoints.map((p) => p.tiltDeg),
                    0.4
                  ).toFixed(1)}
                  °
                </span>
              </div>
              <svg viewBox="0 0 320 76" className="w-full h-16 overflow-visible">
                <path
                  d={sparkPaths.tiltPath}
                  fill="none"
                  stroke="#22d3a6"
                  strokeWidth="2.5"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Right Column: Order Details, PoD Certificate, Cryptographic Chain */}
        <div className="lg:col-span-4 min-w-0 space-y-5">
          {/* Proof of Delivery Card */}
          {order.podSummary && (
            <div className="rounded-2xl border border-[#22d3a6]/45 bg-[#101c1a] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono-tech text-[11px] uppercase text-[#22d3a6]">
                  <CheckCircle2 className="h-4 w-4" />
                  3D LiDAR PoD Verified
                </span>
                <span className="font-mono-tech text-[10px] text-[#f5f1e8]">
                  {order.podSummary.lidarConfidencePct}% conf.
                </span>
              </div>
              <p className="text-xs text-[#f5f1e8] leading-relaxed">
                {order.podSummary.courierNote}
              </p>
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-tech text-[#b7b3a8]">
                <div className="rounded-lg bg-black/35 p-2">
                  Box: {order.podSummary.parcelDimensionsCm.join("×")} cm
                </div>
                <div className="rounded-lg bg-black/35 p-2">
                  Code: {order.podSummary.snapshotCode}
                </div>
              </div>
            </div>
          )}

          {/* Post-Delivery Rating */}
          {order.status === "DELIVERED" && (
            <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 space-y-3">
              <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
                {order.rating ? "Verified Delivery Review" : "Rate This Delivery"}
              </h3>
              {order.rating ? (
                <div className="space-y-1.5">
                  <div className="flex gap-1 text-[#f5b942]">
                    {Array.from({ length: order.rating }).map((_, i) => (
                      <Star key={i} className="h-4 w-4 fill-[#f5b942]" />
                    ))}
                  </div>
                  <p className="text-xs text-[#b7b3a8]">{order.reviewComment}</p>
                </div>
              ) : (
                <form onSubmit={handleSubmitReview} className="space-y-3">
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRating(n)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                          rating >= n
                            ? "border-[#f5b942] bg-[#f5b942]/15 text-[#f5b942]"
                            : "border-white/10 text-[#b0aca0]"
                        }`}
                      >
                        {n}★
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    placeholder="Comment on dish temperature & arrival..."
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-[#f5f1e8]"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#22d3a6] py-2 text-xs font-semibold text-[#08090c] cursor-pointer"
                  >
                    Submit Review
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Order Items & Address */}
          <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 space-y-3">
            <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
              Order Manifest
            </h3>
            <div className="text-xs text-[#b7b3a8]">
              <div>
                <strong className="text-[#f5f1e8]">Drop Zone:</strong>{" "}
                {order.deliveryAddress} ({order.dropZoneType})
              </div>
              {order.courierName && (
                <div className="mt-1">
                  <strong className="text-[#f5f1e8]">Courier:</strong>{" "}
                  {order.courierName}
                </div>
              )}
            </div>
            <div className="space-y-2 pt-2 border-t border-white/10 text-xs">
              {order.items.map((it) => (
                <div key={it.id} className="flex justify-between">
                  <span className="text-[#f5f1e8]">
                    {it.quantity}× {it.name}
                  </span>
                  <span className="font-mono-tech text-[#b7b3a8]">
                    ${((it.unitPriceCents * it.quantity) / 100).toFixed(2)}
                  </span>
                </div>
              ))}
              <div className="flex justify-between pt-2 border-t border-white/10 font-bold text-[#f5f1e8]">
                <span>Total Paid ({order.paymentLast4 ? `•••• ${order.paymentLast4}` : order.paymentMethod})</span>
                <span className="font-mono-tech text-[#ff6b2c]">
                  ${(order.totalCents / 100).toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Tamper-Evident SHA-256 Hash Chain */}
          <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#22d3a6]" />
                <h3 className="font-display text-lg font-semibold text-[#f5f1e8]">
                  SHA-256 Evidence Chain
                </h3>
              </div>
              <button
                type="button"
                onClick={handleVerifyChain}
                className="inline-flex items-center gap-1 rounded-lg border border-[#22d3a6]/40 bg-[#22d3a6]/10 px-2.5 py-1.5 font-mono-tech text-[10px] text-[#22d3a6] hover:bg-[#22d3a6]/20 cursor-pointer"
              >
                <KeyRound className="h-3 w-3" />
                <span>Verify Live</span>
              </button>
            </div>

            {chainReport && (
              <div className="rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 p-2.5 font-mono-tech text-[11px] text-[#22d3a6]">
                {chainReport.chainValid ? "✓" : "!"} Verified {chainReport.nodeCount}{" "}
                HMAC-SHA256 links at{" "}
                {new Date(chainReport.verifiedAt).toLocaleTimeString()}
              </div>
            )}

            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {[...order.evidenceEvents].reverse().map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-white/8 bg-black/35 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tech text-[10px] font-bold text-[#ff6b2c]">
                      #{ev.seq} {ev.stage}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#22d3a6]">
                      {ev.tempC}°C • {ev.tiltDeg}°
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-[#f5f1e8]">
                    {ev.title}
                  </div>
                  <p className="text-[11px] text-[#b7b3a8]">{ev.detail}</p>
                  <div className="font-mono-tech text-[10px] text-[#b0aca0] truncate max-w-full">
                    HMAC: {ev.eventHash}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
