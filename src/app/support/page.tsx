"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bot,
  Headphones,
  Radio,
  ShieldCheck,
  Thermometer,
} from "lucide-react";
import { DualConciergeCore } from "@/components/chat/DualConciergeCore";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { OrderRecord } from "@/lib/types";

export default function SupportHubPage() {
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
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#22d3a6]">
            Unified Dual-Channel Support Architecture
          </span>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#f5f1e8]">
            AI Concierge & Live Human Specialist Desk
          </h1>
          <p className="mt-1 text-sm text-[#b7b3a8]">
            Switch seamlessly between instant AI order/menu intelligence and live
            human dispatch support with real-time SSE updates.
          </p>
        </div>

        <Link
          href="/agent-console"
          className="inline-flex items-center gap-2 rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/12 px-4 py-2.5 text-xs font-semibold text-[#22d3a6] hover:bg-[#22d3a6]/20 min-h-[42px]"
        >
          <Headphones className="h-4 w-4" />
          <span>Open Human Agent Workbench</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Dual Chat */}
        <div className="lg:col-span-8 min-w-0 h-[640px] rounded-3xl border border-white/12 overflow-hidden shadow-2xl">
          <DualConciergeCore initialChannel="ai" />
        </div>

        {/* Side Telemetry & Architecture Guide */}
        <div className="lg:col-span-4 min-w-0 space-y-4">
          <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#ff6b2c]">
              <Bot className="h-4 w-4" />
              <span>Channel 1: AI Concierge Capabilities</span>
            </div>
            <ul className="space-y-1.5 text-xs text-[#b7b3a8]">
              <li>• Live thermal & tilt inspection for your active orders</li>
              <li>• Nutrition, allergen & 3D dish recommendation cards</li>
              <li>• Instant promo validation (CORSO3D, ZEROFEE)</li>
              <li>• One-tap context-preserving escalation to Human Queue</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#22d3a6]">
              <Headphones className="h-4 w-4" />
              <span>Channel 2: Human Support Interface</span>
            </div>
            <ul className="space-y-1.5 text-xs text-[#b7b3a8]">
              <li>• Real-time SSE chat synced with `/agent-console`</li>
              <li>• Attach live 3D thermal snapshots straight into chat</li>
              <li>• Specialist agents view custody hashes & issue resolutions</li>
            </ul>
          </div>

          {user && orders.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#11131a] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#22d3a6]">
                  Linked Account Orders
                </span>
                <ShieldCheck className="h-4 w-4 text-[#22d3a6]" />
              </div>
              <div className="space-y-2">
                {orders.slice(0, 3).map((o) => (
                  <Link
                    key={o.id}
                    href={`/orders/${o.id}`}
                    className="block rounded-xl border border-white/10 bg-black/35 p-3 hover:border-[#ff6b2c]/50 transition"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono-tech font-bold text-[#f5f1e8]">
                        {o.id}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono-tech text-[10px] text-[#22d3a6]">
                        <Radio className="h-3 w-3" />
                        {o.status}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#b7b3a8]">
                      <span>{o.restaurantName}</span>
                      <span className="inline-flex items-center gap-1 text-[#ff6b2c]">
                        <Thermometer className="h-3 w-3" />
                        {o.currentTempC}°C
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
