"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Box,
  Loader2,
  Radio,
  RotateCw,
  ShieldCheck,
  Thermometer,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { MenuItem, OrderRecord } from "@/lib/types";

export default function OrdersHistoryPage() {
  const { user, refreshUser, addToCart, setCartOpen } = useCorso();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "active" | "delivered">("all");
  const loading = Boolean(user) && loadedUserId !== user?.id;

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetch("/api/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (active) setOrders(d.orders || []);
      })
      .finally(() => {
        if (active) setLoadedUserId(user.id);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const handleDemoLogin = async () => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "customer@corso.delivery",
        password: "CorsoUser!2026",
      }),
    });
    if (res.ok) await refreshUser();
  };

  const handleReorder = async (order: OrderRecord) => {
    const res = await fetch("/api/restaurants");
    if (!res.ok) return;
    const data = (await res.json()) as { menuItems: MenuItem[] };
    for (const oi of order.items) {
      const found = data.menuItems.find((m) => m.id === oi.menuItemId);
      if (found) {
        addToCart(found, oi.quantity, oi.modifiers, oi.specialNotes || "", true);
      }
    }
    setCartOpen(true);
  };

  const visibleOrders = orders.filter((o) => {
    if (filter === "active")
      return !["DELIVERED", "CANCELLED"].includes(o.status);
    if (filter === "delivered") return o.status === "DELIVERED";
    return true;
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-semibold text-[#f5f1e8]">
          Your Order Vault & 3D Receipts
        </h1>
        <p className="text-sm text-[#b7b3a8]">
          Sign in to inspect your active deliveries, SHA-256 custody records, and
          reorder favorite dishes.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={handleDemoLogin}
            className="rounded-xl bg-[#ff6b2c] px-5 py-3 text-sm font-semibold text-[#08090c] cursor-pointer"
          >
            1-Click Demo Customer (Maya Lin)
          </button>
          <Link
            href="/auth"
            className="rounded-xl border border-white/15 px-5 py-3 text-sm text-[#f5f1e8]"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#22d3a6]">
            Encrypted Order Ledger
          </span>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#f5f1e8]">
            Orders & 3D Custody Evidence
          </h1>
        </div>

        <div className="flex gap-2">
          {(["all", "active", "delivered"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium capitalize cursor-pointer ${
                filter === f
                  ? "border-[#ff6b2c] bg-[#ff6b2c] text-[#08090c]"
                  : "border-white/12 bg-white/5 text-[#b7b3a8]"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center text-sm text-[#b7b3a8]">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          Loading order history...
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center space-y-3">
          <p className="text-sm text-[#b7b3a8]">No orders found in this view.</p>
          <Link
            href="/explore"
            className="inline-flex items-center gap-2 rounded-xl bg-[#ff6b2c] px-4 py-2.5 text-xs font-semibold text-[#08090c]"
          >
            Order 3D Cuisine
          </Link>
        </div>
      ) : (
        <div className="grid gap-4">
          {visibleOrders.map((order) => (
            <div
              key={order.id}
              className="rounded-2xl border border-white/10 bg-[#11131a] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono-tech text-sm font-bold text-[#f5f1e8]">
                    {order.id}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#22d3a6]/40 bg-[#22d3a6]/12 px-2.5 py-0.5 font-mono-tech text-[10px] text-[#22d3a6]">
                    <Radio className="h-3 w-3" />
                    {order.status}
                  </span>
                  {order.chainVerified && (
                    <span className="inline-flex items-center gap-1 font-mono-tech text-[10px] text-[#22d3a6]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      SHA-256 Intact
                    </span>
                  )}
                </div>

                <div className="text-sm font-medium text-[#f5f1e8]">
                  {order.restaurantName}{" "}
                  <span className="text-[#7b7973]">•</span>{" "}
                  <span className="text-[#b7b3a8]">
                    {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tech text-[#b7b3a8]">
                  <span className="inline-flex items-center gap-1 text-[#ff6b2c]">
                    <Thermometer className="h-3.5 w-3.5" />
                    {order.currentTempC}°C
                  </span>
                  <span>Seal {order.sealCode}</span>
                  <span>${(order.totalCents / 100).toFixed(2)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleReorder(order)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-medium text-[#f5f1e8] hover:bg-white/10 min-h-[42px] cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Reorder</span>
                </button>
                <Link
                  href={`/orders/${order.id}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff6b2c] px-4 py-2.5 text-xs font-semibold text-[#08090c] hover:bg-[#ff7f47] min-h-[42px]"
                >
                  <Box className="h-3.5 w-3.5" />
                  <span>Open 3D Tracker</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
