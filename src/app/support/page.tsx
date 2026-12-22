"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DualConciergeCore } from "@/components/chat/DualConciergeCore";
import { Temp } from "@/components/marketplace/DishCard";
import { useCorso } from "@/components/providers/CorsoProvider";
import { STATUS_LABEL } from "@/lib/order-status";
import { dishPhoto } from "@/lib/photos";
import type { OrderRecord } from "@/lib/types";

export default function HelpPage() {
  const { user } = useCorso();
  const [orders, setOrders] = useState<OrderRecord[]>([]);

  useEffect(() => {
    if (!user) return;
    fetch("/api/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setOrders(d.orders || []))
      .catch(() => {});
  }, [user]);

  return (
    <div className="wrap grid gap-12 pb-24 pt-10 lg:grid-cols-[1fr_1.5fr] lg:gap-20 lg:pt-16">
      <div className="space-y-10">
        <div className="space-y-5">
          <h1 className="title-xl">Help</h1>
          <p className="lead">
            Ask the assistant and get an answer at once, or write to a person. Either way your order comes along, so you
            won&rsquo;t have to explain it twice.
          </p>
        </div>
        {user && orders.length > 0 && (
          <section aria-labelledby="help-orders">
            <h2 id="help-orders" className="title-md mb-4">
              Is it about one of these?
            </h2>
            <ul className="border-t border-line">
              {orders.slice(0, 3).map((o) => (
                <li key={o.id} className="border-b border-line">
                  <Link href={`/orders/${o.id}`} className="grid grid-cols-[72px_1fr] items-center gap-4 py-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={dishPhoto(o.items[0]?.menuItemId ?? "").src} alt="" width={72} height={72} className="h-18 w-18 rounded-lg object-cover" />
                    <span>
                      <strong className="block">{o.items[0]?.name}</strong>
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 text-ink-2">
                        {STATUS_LABEL[o.status]} <Temp c={o.currentTempC} />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Link href="/agent-console" className="link inline-flex min-h-11 items-center font-semibold">
          I work on the support desk
        </Link>
      </div>
      <div className={`min-w-0 overflow-hidden rounded-2xl border border-line lg:h-[min(760px,82svh)] lg:min-h-[560px] ${user ? "h-[82svh] min-h-[560px]" : ""}`}>
        <DualConciergeCore initialChannel="ai" />
      </div>
    </div>
  );
}
