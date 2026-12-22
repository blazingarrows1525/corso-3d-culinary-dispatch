"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CityMap } from "@/components/city/CityMap";
import type { CityPin } from "@/components/city/CityScene";
import { SignInPrompt } from "@/components/layout/SignInPrompt";
import { Temp } from "@/components/marketplace/DishCard";
import { useCorso } from "@/components/providers/CorsoProvider";
import { STATUS_LABEL, isActive } from "@/lib/order-status";
import { money } from "@/lib/photos";
import type { OrderRecord, OrderStatus } from "@/lib/types";

interface DistrictStatNode {
  restaurantId: string;
  name: string;
  district: string;
  lat: number;
  lng: number;
}

/** What each role may do next with an order. */
const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string; by: "merchant" | "courier" }>> = {
  PLACED: { to: "CONFIRMED", label: "Accept", by: "merchant" },
  CONFIRMED: { to: "PREPARING", label: "Start cooking", by: "merchant" },
  PREPARING: { to: "QUALITY_SEALED", label: "Seal the box", by: "merchant" },
  QUALITY_SEALED: { to: "PICKED_UP", label: "Pick up", by: "courier" },
  PICKED_UP: { to: "IN_TRANSIT", label: "Start riding", by: "courier" },
  IN_TRANSIT: { to: "ARRIVING", label: "Arriving", by: "courier" },
  ARRIVING: { to: "DELIVERED", label: "Hand over", by: "courier" },
};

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
  const { user, authLoading } = useCorso();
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
        setStatusMsg(json.error || "That change was refused, so nothing moved");
      } else {
        setStatusMsg(`${orderId} is now ${STATUS_LABEL[json.order.status as OrderStatus].toLowerCase()}`);
        await loadOverview();
      }
    } catch {
      setData(snapshot);
      setStatusMsg("The network dropped, so nothing moved");
    } finally {
      setBusyOrderId(null);
    }
  };

  if (!isStaff || !user) {
    return (
      <div className="wrap grid gap-12 py-16 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:py-24">
        {authLoading ? (
          <h1 className="title-lg">Operations</h1>
        ) : (
          <SignInPrompt title="Run the evening from a map" role="courier" demoLabel="Try it as a rider">
            <p>
              Kitchens accept and seal orders here, riders move them, and everyone sees the same live map of Manhattan.
              Customer accounts can&rsquo;t change anything on this page.
            </p>
          </SignInPrompt>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/food/rider-day-1200.webp" srcSet="/food/rider-day-640.webp 640w, /food/rider-day-1200.webp 1200w" sizes="(min-width: 1024px) 48vw, 92vw" alt="A bicycle courier with an insulated box riding down a narrow street" width={1200} height={800} className="w-full rounded-lg object-cover" />
      </div>
    );
  }

  const active = data?.orders.filter((o) => isActive(o.status)) ?? [];
  const pins: CityPin[] = [
    ...(data?.districtStats ?? []).map((d) => ({ id: d.restaurantId, lat: d.lat, lng: d.lng, label: d.name })),
    ...active.slice(0, 6).map((o) => ({ id: o.id, lat: o.deliveryLat, lng: o.deliveryLng, label: o.id.replace("ORD-", ""), tone: "door" as const })),
  ];
  const ride = active.find((o) => ["PICKED_UP", "IN_TRANSIT", "ARRIVING"].includes(o.status));

  return (
    <div className="pb-20">
      <div className="wrap flex flex-wrap items-end justify-between gap-4 py-10">
        <h1 className="title-xl">Operations</h1>
        <div className="flex flex-wrap gap-3">
          <Link href="/agent-console" className="btn btn-line">
            Support desk
          </Link>
          <button type="button" onClick={loadOverview} className="btn btn-line">
            Refresh
          </button>
        </div>
      </div>

      {loading || !data ? (
        <p role="status" className="wrap min-h-[60vh] text-ink-2">
          Loading orders
        </p>
      ) : (
        <>
          <CityMap
            className="h-[62svh] min-h-[420px]"
            pins={pins}
            from={ride ? [ride.kitchenLat, ride.kitchenLng] : undefined}
            to={ride ? [ride.deliveryLat, ride.deliveryLng] : undefined}
            progress={ride ? Math.max(0, (ride.progressPct - 50) / 48) : 0}
            tempAt={ride ? () => ride.currentTempC : undefined}
            label="3D operations map"
            description={`${data.districtStats.length} kitchens and ${active.length} active ${active.length === 1 ? "order" : "orders"}. ${data.districtStats
              .map((d) => `${d.name} at ${d.lat.toFixed(4)}, ${d.lng.toFixed(4)}`)
              .join("; ")}.`}
          />

          <dl className="wrap grid grid-cols-2 gap-x-6 gap-y-8 border-b border-line py-10 lg:grid-cols-4">
            {[
              ["On the way", String(data.kpis.activeOrders)],
              ["Taken so far", money(data.kpis.grossRevenueCents)],
              ["Waiting for support", String(data.kpis.openHumanTickets)],
              ["Records intact", `${data.kpis.chainVerifiedPct}%`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink-2">{k}</dt>
                <dd className="reading mt-2 text-[clamp(2rem,4vw,3.75rem)]">{v}</dd>
              </div>
            ))}
          </dl>

          <section className="wrap pt-12" aria-labelledby="queue-title">
            <h2 id="queue-title" className="title-lg mb-6">
              {data.orders.length === 1 ? "One order" : `${data.orders.length} orders`}
            </h2>
            <p role="status" className={statusMsg ? "mb-6 rounded-lg bg-ink/8 px-4 py-3 font-medium" : "sr-only"}>
              {statusMsg}
            </p>
            <ul className="border-t border-line">
              {data.orders.map((order) => {
                const step = NEXT[order.status];
                const allowed = step && (user.role === "admin" || user.role === step.by);
                return (
                  <li key={order.id} className="grid gap-4 border-b border-line py-5 lg:grid-cols-[8rem_1fr_auto] lg:items-center">
                    <span className="flex items-center gap-4 lg:block lg:space-y-1">
                      <strong className="block">{STATUS_LABEL[order.status]}</strong>
                      <Temp c={order.currentTempC} />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {order.restaurantName} to {order.deliveryAddress}
                      </span>
                      <span className="block text-sm text-ink-2">
                        {order.id}, seal {order.sealCode}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-3">
                      {allowed && order.status === "ARRIVING" && (
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          aria-label={`Delivery code for ${order.id}`}
                          placeholder="Code"
                          value={otpInputs[order.id] || ""}
                          onChange={(e) => setOtpInputs((p) => ({ ...p, [order.id]: e.target.value }))}
                          className="min-h-12 w-28 rounded-lg border border-line-strong bg-card px-3 tabular-nums"
                        />
                      )}
                      {allowed && step && (
                        <button type="button" disabled={busyOrderId === order.id} onClick={() => handleTransition(order.id, step.to)} className="btn btn-ink">
                          {step.label}
                        </button>
                      )}
                      <Link href={`/orders/${order.id}`} prefetch={false} className="btn btn-line">
                        Open
                      </Link>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
