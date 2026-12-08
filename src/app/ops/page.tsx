"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Box,
  ChefHat,
  Headphones,
  Loader2,
  Lock,
  ShieldCheck,
  Thermometer,
  Truck,
  UserCog,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import {
  SpatialOpsScene3D,
  type DistrictStatNode,
} from "@/components/three/SpatialOpsScene3D";
import type { OrderRecord, OrderStatus } from "@/lib/types";

interface OpsOverviewPayload {
  role: string;
  kpis: {
    totalOrders: number;
    grossRevenueCents: number;
    activeOrders: number;
    openHumanTickets: number;
    chainVerifiedPct: number;
  };
  orders: OrderRecord[];
  districtStats: DistrictStatNode[];
}

export default function OpsPortalPage() {
  const { user, refreshUser } = useCorso();
  const [data, setData] = useState<OpsOverviewPayload | null>(null);
  const [loadedStaffId, setLoadedStaffId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const isStaff =
    user &&
    ["merchant", "courier", "support_agent", "admin"].includes(user.role);
  const loading = Boolean(isStaff) && loadedStaffId !== user?.id;

  const loadOverview = useCallback(async () => {
    if (!isStaff || !user) return;
    try {
      const res = await fetch("/api/ops/overview", { cache: "no-store" });
      if (res.ok) {
        setData((await res.json()) as OpsOverviewPayload);
      }
    } finally {
      setLoadedStaffId(user.id);
    }
  }, [isStaff, user]);

  useEffect(() => {
    if (!isStaff || !user) return;
    let active = true;
    fetch("/api/ops/overview", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: OpsOverviewPayload | null) => {
        if (active && json) setData(json);
      })
      .finally(() => {
        if (active) setLoadedStaffId(user.id);
      });
    return () => {
      active = false;
    };
  }, [isStaff, user]);

  const handleStaffLogin = async (email: string, password: string) => {
    setStatusMsg(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (res.ok) {
      await refreshUser();
    }
  };

  const handleTransition = async (orderId: string, targetStage: OrderStatus) => {
    setBusyOrderId(orderId);
    setStatusMsg(null);
    // Snapshot & optimistic stage patch before awaiting network
    const snapshot = data;
    if (snapshot) {
      setData({
        ...snapshot,
        orders: snapshot.orders.map((ord) =>
          ord.id === orderId ? { ...ord, status: targetStage } : ord
        ),
      });
    }
    try {
      const res = await fetch(`/api/orders/${orderId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetStage,
          otpInput: otpInputs[orderId] || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setData(snapshot);
        setStatusMsg(json.error || "Stage transition denied (rolled back)");
      } else {
        setStatusMsg(`Updated ${orderId} → ${json.order.status}`);
        await loadOverview();
      }
    } catch {
      setData(snapshot);
      setStatusMsg("Network error — optimistic stage change rolled back");
    } finally {
      setBusyOrderId(null);
    }
  };

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 text-center space-y-6">
        <div className="mx-auto w-fit rounded-2xl border border-[#ff6b2c]/40 bg-[#ff6b2c]/10 p-4 text-[#ff6b2c]">
          <Lock className="h-8 w-8" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-3xl font-semibold text-[#f5f1e8]">
            Operations, Kitchen & Courier Command (RBAC Protected)
          </h1>
          <p className="text-sm text-[#b7b3a8]">
            Customers cannot mutate kitchen or courier dispatch states. Authenticate
            as Merchant, Courier, Support Agent, or Admin to operate the live
            pipeline and 3D Spatial City Observatory.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 text-left">
          {[
            {
              label: "Chef Kenji Sato (Merchant)",
              email: "merchant@corso.delivery",
              pass: "CorsoChef!2026",
              icon: ChefHat,
              color: "#f5b942",
            },
            {
              label: "Marco Vance (Thermal Courier)",
              email: "courier@corso.delivery",
              pass: "CorsoRider!2026",
              icon: Truck,
              color: "#3b82f6",
            },
            {
              label: "Elena Rostova (Human Agent)",
              email: "agent@corso.delivery",
              pass: "CorsoAgent!2026",
              icon: Headphones,
              color: "#22d3a6",
            },
            {
              label: "Devon Sterling (Ops Admin)",
              email: "admin@corso.delivery",
              pass: "CorsoAdmin!2026",
              icon: UserCog,
              color: "#a855f7",
            },
          ].map((staff) => {
            const Icon = staff.icon;
            return (
              <button
                key={staff.email}
                type="button"
                onClick={() => handleStaffLogin(staff.email, staff.pass)}
                className="rounded-2xl border border-white/12 bg-[#11131a] p-4 flex items-center gap-3 hover:border-white/30 cursor-pointer"
              >
                <span
                  className="rounded-xl p-2.5"
                  style={{
                    backgroundColor: `${staff.color}20`,
                    color: staff.color,
                  }}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <div className="text-sm font-semibold text-[#f5f1e8]">
                    {staff.label}
                  </div>
                  <div className="font-mono-tech text-[11px] text-[#7b7973]">
                    {staff.email}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#ff6b2c]">
            Authenticated Role: {user?.role.replace("_", " ")} • {user?.name}
          </span>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#f5f1e8]">
            Spatial Ops & Kitchen/Courier Dispatch Console
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/agent-console"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/12 px-4 py-2.5 text-xs font-semibold text-[#22d3a6]"
          >
            <Headphones className="h-4 w-4" />
            <span>Human Agent Console</span>
          </Link>
          <button
            type="button"
            onClick={loadOverview}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs text-[#f5f1e8] cursor-pointer"
          >
            Refresh Telemetry
          </button>
        </div>
      </div>

      {loading || !data ? (
        <div className="py-16 flex justify-center text-sm text-[#b7b3a8]">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          Loading 3D spatial operations observatory...
        </div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
              <div className="font-mono-tech text-[10px] uppercase text-[#7b7973]">
                Active Deliveries
              </div>
              <div className="mt-1 font-mono-tech text-2xl font-bold text-[#ff6b2c]">
                {data.kpis.activeOrders}
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
              <div className="font-mono-tech text-[10px] uppercase text-[#7b7973]">
                Gross Volume
              </div>
              <div className="mt-1 font-mono-tech text-2xl font-bold text-[#f5f1e8]">
                ${(data.kpis.grossRevenueCents / 100).toFixed(2)}
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
              <div className="font-mono-tech text-[10px] uppercase text-[#7b7973]">
                Open Human Tickets
              </div>
              <div className="mt-1 font-mono-tech text-2xl font-bold text-[#22d3a6]">
                {data.kpis.openHumanTickets}
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4">
              <div className="font-mono-tech text-[10px] uppercase text-[#7b7973]">
                SHA-256 Chain Integrity
              </div>
              <div className="mt-1 font-mono-tech text-2xl font-bold text-[#22d3a6]">
                {data.kpis.chainVerifiedPct}%
              </div>
            </div>
          </div>

          {/* 3D Spatial Observatory */}
          <div className="rounded-3xl border border-white/12 bg-[#0c0e14] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6]">
                  Live 3D District Dispatch Matrix
                </span>
                <h2 className="font-display text-xl font-semibold text-[#f5f1e8]">
                  3D City Order Density & Thermal Hubs
                </h2>
              </div>
              <span className="font-mono-tech text-[11px] text-[#b7b3a8]">
                Drag to Orbit • {data.districtStats.length} Active Hubs
              </span>
            </div>
            <SpatialOpsScene3D
              districts={data.districtStats}
              heightClass="h-[340px]"
            />
          </div>

          {statusMsg && (
            <div className="rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 px-4 py-2.5 text-xs text-[#22d3a6]">
              {statusMsg}
            </div>
          )}

          {/* Live Order Dispatch Queue */}
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-semibold text-[#f5f1e8]">
              Kitchen & Courier Order Pipeline ({data.orders.length})
            </h2>

            <div className="grid gap-4">
              {data.orders.map((order) => {
                const isBusy = busyOrderId === order.id;
                const canMerchant =
                  user?.role === "merchant" || user?.role === "admin";
                const canCourier =
                  user?.role === "courier" || user?.role === "admin";

                return (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-white/10 bg-[#11131a] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono-tech text-sm font-bold text-[#f5f1e8]">
                          {order.id}
                        </span>
                        <span className="rounded-full border border-[#ff6b2c]/40 bg-[#ff6b2c]/12 px-2.5 py-0.5 font-mono-tech text-[10px] text-[#ff6b2c]">
                          {order.status}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-tech text-[11px] text-[#22d3a6]">
                          <Thermometer className="h-3.5 w-3.5" />
                          {order.currentTempC}°C
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-tech text-[11px] text-[#b7b3a8]">
                          <ShieldCheck className="h-3.5 w-3.5 text-[#22d3a6]" />
                          {order.sealCode}
                        </span>
                      </div>
                      <div className="text-xs text-[#b7b3a8]">
                        {order.restaurantName} → {order.deliveryAddress} (
                        {order.dropZoneType})
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canMerchant && order.status === "PLACED" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTransition(order.id, "CONFIRMED")}
                          className="rounded-xl bg-[#f5b942] px-3.5 py-2 text-xs font-semibold text-[#08090c] cursor-pointer"
                        >
                          Confirm Kitchen
                        </button>
                      )}
                      {canMerchant && order.status === "CONFIRMED" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTransition(order.id, "PREPARING")}
                          className="rounded-xl bg-[#ff6b2c] px-3.5 py-2 text-xs font-semibold text-[#08090c] cursor-pointer"
                        >
                          Start Prep
                        </button>
                      )}
                      {canMerchant && order.status === "PREPARING" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleTransition(order.id, "QUALITY_SEALED")
                          }
                          className="rounded-xl bg-[#22d3a6] px-3.5 py-2 text-xs font-semibold text-[#08090c] cursor-pointer"
                        >
                          Lock NFC Seal
                        </button>
                      )}
                      {canCourier && order.status === "QUALITY_SEALED" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTransition(order.id, "PICKED_UP")}
                          className="rounded-xl bg-[#3b82f6] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          Courier Pickup
                        </button>
                      )}
                      {canCourier && order.status === "PICKED_UP" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTransition(order.id, "IN_TRANSIT")}
                          className="rounded-xl bg-[#3b82f6] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          Start 3D Transit
                        </button>
                      )}
                      {canCourier && order.status === "IN_TRANSIT" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTransition(order.id, "ARRIVING")}
                          className="rounded-xl bg-[#f5b942] px-3.5 py-2 text-xs font-semibold text-[#08090c] cursor-pointer"
                        >
                          Enter Drop Geofence
                        </button>
                      )}
                      {canCourier && order.status === "ARRIVING" && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={4}
                            placeholder="OTP"
                            value={otpInputs[order.id] || ""}
                            onChange={(e) =>
                              setOtpInputs((p) => ({
                                ...p,
                                [order.id]: e.target.value,
                              }))
                            }
                            className="w-20 rounded-xl border border-white/20 bg-black/40 px-2.5 py-2 font-mono-tech text-xs text-[#f5f1e8]"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleTransition(order.id, "DELIVERED")}
                            className="rounded-xl bg-[#22d3a6] px-3.5 py-2 text-xs font-semibold text-[#08090c] cursor-pointer"
                          >
                            Verify & PoD
                          </button>
                        </div>
                      )}

                      <Link
                        href={`/orders/${order.id}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-[#f5f1e8] hover:bg-white/10"
                      >
                        <Box className="h-3.5 w-3.5 text-[#ff6b2c]" />
                        <span>3D Twin</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
