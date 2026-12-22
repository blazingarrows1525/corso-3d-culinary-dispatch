"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { SignInPrompt } from "@/components/layout/SignInPrompt";
import { Temp } from "@/components/marketplace/DishCard";
import { STATUS_LABEL, isActive } from "@/lib/order-status";
import { dishPhoto, money } from "@/lib/photos";
import type { MenuItem, OrderRecord } from "@/lib/types";

export default function OrdersHistoryPage() {
  const { user, authLoading, addToCart, setCartOpen } = useCorso();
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
      <div className="wrap py-20 lg:py-28">
        {authLoading ? (
          <h1 className="title-lg">Your orders</h1>
        ) : (
          <SignInPrompt title="Your orders">
            <p>Sign in to follow a delivery or order something again. The demo account already has one on the road.</p>
          </SignInPrompt>
        )}
      </div>
    );
  }

  return (
    <div className="wrap pb-24 pt-10 lg:pt-16">
      <h1 className="title-xl">Orders</h1>
      <div className="mt-8 flex gap-6 border-y border-line" role="group" aria-label="Show">
        {(
          [
            ["all", "All"],
            ["active", "On the way"],
            ["delivered", "Delivered"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className="min-h-14 cursor-pointer border-b-3 border-transparent text-ink-2 hover:text-ink aria-pressed:border-ink aria-pressed:font-semibold aria-pressed:text-ink"
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <p role="status" className="min-h-[40vh] py-12 text-ink-2">
          Loading your orders
        </p>
      ) : visibleOrders.length === 0 ? (
        <div className="space-y-5 py-16">
          <p className="title-md">Nothing here yet</p>
          <Link href="/explore" prefetch={false} className="btn btn-ink">
            See the menu
          </Link>
        </div>
      ) : (
        <ul>
          {visibleOrders.map((order) => (
            <li key={order.id} className="grid gap-5 border-b border-line py-7 sm:grid-cols-[180px_1fr] lg:grid-cols-[260px_1fr_auto] lg:items-center lg:gap-8">
              <Link href={`/orders/${order.id}`} prefetch={false} tabIndex={-1} aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={dishPhoto(order.items[0]?.menuItemId ?? "").src} alt="" width={640} height={420} loading="lazy" className="aspect-[3/2] w-full rounded-lg object-cover" />
              </Link>
              <div className="min-w-0 space-y-2">
                <h2 className="title-md">{order.items.map((i) => (i.quantity > 1 ? `${i.quantity} × ${i.name}` : i.name)).join(", ")}</h2>
                <p className="text-ink-2">
                  {order.restaurantName}, {money(order.totalCents)}
                </p>
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <strong>{STATUS_LABEL[order.status]}</strong>
                  <Temp c={order.currentTempC} />
                  {isActive(order.status) && <span className="text-ink-2">{order.estimatedMinutesLeft} min to go</span>}
                </p>
                <p className="text-sm text-ink-3">{order.id}</p>
              </div>
              <div className="flex flex-wrap gap-3 lg:w-40 lg:flex-col">
                <Link href={`/orders/${order.id}`} prefetch={false} className="btn btn-ink">
                  {isActive(order.status) ? "Follow it" : "See the record"}
                </Link>
                <button type="button" onClick={() => handleReorder(order)} className="btn btn-line">
                  Order again
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
