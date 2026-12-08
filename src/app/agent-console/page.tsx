"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Box,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { ChatAttachment, ChatThreadRecord, OrderRecord } from "@/lib/types";

export default function AgentConsolePage() {
  const { user, refreshUser } = useCorso();
  const [threads, setThreads] = useState<ChatThreadRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linkedOrder, setLinkedOrder] = useState<OrderRecord | null>(null);
  const [replyText, setReplyText] = useState("");
  const [internalNote, setInternalNote] = useState(false);
  const [loadedStaffId, setLoadedStaffId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const isStaff =
    user?.role === "support_agent" || user?.role === "admin";
  const loading = Boolean(isStaff) && loadedStaffId !== user?.id;

  const loadThreads = useCallback(async () => {
    if (!isStaff || !user) return;
    try {
      const res = await fetch("/api/chat/threads", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { threads: ChatThreadRecord[] };
        const humanThreads = (data.threads || []).filter(
          (t) => t.channel === "human"
        );
        setThreads(humanThreads);
        setSelectedId((prev) => prev || humanThreads[0]?.id || null);
      }
    } finally {
      setLoadedStaffId(user.id);
    }
  }, [isStaff, user]);

  useEffect(() => {
    if (!isStaff || !user) return;
    let active = true;
    fetch("/api/chat/threads", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { threads: ChatThreadRecord[] } | null) => {
        if (!active || !data) return;
        const humanThreads = (data.threads || []).filter(
          (t) => t.channel === "human"
        );
        setThreads(humanThreads);
        setSelectedId((prev) => prev || humanThreads[0]?.id || null);
      })
      .finally(() => {
        if (active) setLoadedStaffId(user.id);
      });
    return () => {
      active = false;
    };
  }, [isStaff, user]);

  const activeThread =
    threads.find((t) => t.id === selectedId) || threads[0] || null;
  const activeOrderId = activeThread?.orderId ?? null;

  // Fetch linked order telemetry when active ticket changes
  useEffect(() => {
    if (!isStaff || !activeOrderId) return;
    let active = true;
    fetch(`/api/orders/${activeOrderId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active) setLinkedOrder(d?.order ?? null);
      })
      .catch(() => {
        if (active) setLinkedOrder(null);
      });
    return () => {
      active = false;
    };
  }, [isStaff, activeOrderId]);
  const effectiveLinkedOrder =
    activeOrderId && linkedOrder?.id === activeOrderId ? linkedOrder : null;

  // Live SSE updates on active thread
  useEffect(() => {
    if (!isStaff || !activeThread?.id) return;
    const es = new EventSource(`/api/chat/threads/${activeThread.id}/stream`);
    es.addEventListener("thread", (ev) => {
      try {
        const updated = JSON.parse((ev as MessageEvent).data) as ChatThreadRecord;
        setThreads((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t))
        );
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [isStaff, activeThread?.id]);

  const handleAgentSignIn = async () => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "agent@corso.delivery",
        password: "CorsoAgent!2026",
      }),
    });
    if (res.ok) await refreshUser();
  };

  const handleThreadAction = async (
    action: "claim" | "resolve" | "reopen" | "set_priority",
    priority?: "normal" | "high" | "urgent"
  ) => {
    if (!activeThread) return;
    const res = await fetch(`/api/chat/threads/${activeThread.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, priority }),
    });
    const data = await res.json();
    if (res.ok && data.thread) {
      setThreads((prev) =>
        prev.map((t) => (t.id === data.thread.id ? data.thread : t))
      );
    }
  };

  const sendReply = async (
    customText?: string,
    customAttachments: ChatAttachment[] = []
  ) => {
    const content = (customText ?? replyText).trim();
    if (!content || !activeThread || sending) return;
    setSending(true);
    if (!customText) setReplyText("");
    try {
      const res = await fetch(`/api/chat/threads/${activeThread.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          isInternalNote: customText ? false : internalNote,
          attachments: customAttachments,
        }),
      });
      const data = await res.json();
      if (res.ok && data.thread) {
        setThreads((prev) =>
          prev.map((t) => (t.id === data.thread.id ? data.thread : t))
        );
      }
    } finally {
      setSending(false);
    }
  };

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-5">
        <div className="mx-auto w-fit rounded-2xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 p-4 text-[#22d3a6]">
          <Lock className="h-8 w-8" />
        </div>
        <h1 className="font-display text-3xl font-semibold text-[#f5f1e8]">
          Human Support Agent Workbench (RBAC Protected)
        </h1>
        <p className="text-sm text-[#b7b3a8]">
          This live queue interface requires <code>support_agent</code> or{" "}
          <code>admin</code> clearance.
          {user && (
            <span>
              {" "}
              You are currently signed in as <strong>{user.role}</strong>.
            </span>
          )}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={handleAgentSignIn}
            className="rounded-xl bg-[#22d3a6] px-5 py-3 text-sm font-semibold text-[#08090c] hover:bg-[#38e2b7] cursor-pointer"
          >
            1-Click Sign In as Support Agent (Elena Rostova)
          </button>
          <Link
            href="/support"
            className="rounded-xl border border-white/15 px-5 py-3 text-sm text-[#f5f1e8]"
          >
            Back to Customer Support
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#22d3a6]">
            Live Specialist Workbench • {user?.name}
          </span>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#f5f1e8]">
            Human Support Agent Console
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadThreads}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs text-[#f5f1e8] hover:bg-white/10 cursor-pointer"
          >
            Refresh Queue
          </button>
          <Link
            href="/support"
            className="rounded-xl border border-[#ff6b2c]/40 bg-[#ff6b2c]/10 px-4 py-2 text-xs text-[#ff6b2c]"
          >
            Customer View
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center text-sm text-[#b7b3a8]">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          Loading escalated & live human queue...
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Queue List */}
          <div className="lg:col-span-3 min-w-0 rounded-2xl border border-white/10 bg-[#11131a] p-4 space-y-3">
            <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[#b7b3a8]">
              Human Queue ({threads.length})
            </div>
            <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
              {threads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                    activeThread?.id === t.id
                      ? "border-[#22d3a6] bg-[#22d3a6]/12"
                      : "border-white/10 bg-black/30 hover:border-white/25"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono-tech text-[10px] uppercase text-[#ff6b2c]">
                      {t.priority}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#22d3a6]">
                      {t.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="mt-1 font-semibold text-xs text-[#f5f1e8] truncate">
                    {t.subject}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#b7b3a8]">
                    {t.customerName} {t.orderId ? `• ${t.orderId}` : ""}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Active Chat Conversation */}
          <div className="lg:col-span-6 min-w-0 flex h-[620px] flex-col rounded-2xl border border-white/10 bg-[#0d1017] overflow-hidden">
            {!activeThread ? (
              <div className="flex-1 flex items-center justify-center text-sm text-[#7b7973]">
                Select a ticket from the queue.
              </div>
            ) : (
              <>
                <div className="border-b border-white/10 bg-[#121621] p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-sm text-[#f5f1e8]">
                        {activeThread.subject}
                      </h2>
                      <div className="text-[11px] text-[#b7b3a8]">
                        Customer: {activeThread.customerName} ({activeThread.customerEmail})
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleThreadAction("claim")}
                        className="rounded-lg border border-[#22d3a6]/40 bg-[#22d3a6]/12 px-2.5 py-1 text-[11px] font-medium text-[#22d3a6] cursor-pointer"
                      >
                        Claim
                      </button>
                      <button
                        type="button"
                        onClick={() => handleThreadAction("set_priority", "urgent")}
                        className="rounded-lg border border-[#f5b942]/40 bg-[#f5b942]/12 px-2.5 py-1 text-[11px] font-medium text-[#f5b942] cursor-pointer"
                      >
                        Urgent
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleThreadAction(
                            activeThread.status === "resolved" ? "reopen" : "resolve"
                          )
                        }
                        className="rounded-lg border border-white/15 bg-white/6 px-2.5 py-1 text-[11px] text-[#f5f1e8] cursor-pointer"
                      >
                        {activeThread.status === "resolved" ? "Reopen" : "Resolve"}
                      </button>
                    </div>
                  </div>

                  {activeThread.handoffSummary && (
                    <div className="rounded-xl border border-[#ff6b2c]/30 bg-[#ff6b2c]/10 p-2.5 text-[11px] text-[#f5f1e8]">
                      <span className="font-mono-tech text-[10px] uppercase text-[#ff6b2c] mr-1.5">
                        AI Escalation Brief:
                      </span>
                      {activeThread.handoffSummary}
                    </div>
                  )}
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {activeThread.messages?.map((m) => {
                    const isAgent = m.senderType === "human_agent";
                    const isSystem = m.senderType === "system";
                    if (isSystem) {
                      return (
                        <div
                          key={m.id}
                          className="rounded-lg bg-white/5 px-3 py-1.5 text-center text-[11px] text-[#7b7973]"
                        >
                          {m.content}
                        </div>
                      );
                    }
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isAgent ? "items-end" : "items-start"}`}
                      >
                        <span className="mb-1 font-mono-tech text-[10px] text-[#7b7973]">
                          {m.senderName}
                          {m.isInternalNote ? " • INTERNAL NOTE (PRIVATE)" : ""}
                        </span>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            m.isInternalNote
                              ? "border border-[#f5b942]/45 bg-[#2a2110] text-[#fde68a]"
                              : isAgent
                                ? "bg-[#22d3a6] text-[#08090c] font-medium"
                                : "border border-white/12 bg-[#161a24] text-[#f5f1e8]"
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Composer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendReply();
                  }}
                  className="border-t border-white/10 bg-[#121621] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-[#b7b3a8]">
                      <input
                        type="checkbox"
                        checked={internalNote}
                        onChange={(e) => setInternalNote(e.target.checked)}
                        className="accent-[#f5b942]"
                      />
                      <span>
                        Post as Internal Staff Note (hidden from customer)
                      </span>
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={
                        internalNote
                          ? "Write internal dispatch note..."
                          : "Send live response to customer..."
                      }
                      className="flex-1 rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-xs text-[#f5f1e8] focus:border-[#22d3a6] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sending || !replyText.trim()}
                      className="rounded-xl bg-[#22d3a6] px-4 py-2.5 text-xs font-semibold text-[#08090c] disabled:opacity-45 cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>

          {/* Right Context & Macros */}
          <div className="lg:col-span-3 min-w-0 space-y-4">
            <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#22d3a6]">
                <Sparkles className="h-4 w-4" />
                <span>Specialist Resolution Macros</span>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={!activeThread}
                  onClick={() =>
                    sendReply(
                      "I have verified your thermal seal and prioritized courier dispatch. Attaching your live telemetry proof card below.",
                      effectiveLinkedOrder
                        ? [
                            {
                              type: "evidence_snapshot",
                              title: `Verified Custody • ${effectiveLinkedOrder.id}`,
                              subtitle: `${effectiveLinkedOrder.currentTempC}°C • Seal ${effectiveLinkedOrder.sealCode}`,
                              data: { orderId: effectiveLinkedOrder.id },
                            },
                          ]
                        : []
                    )
                  }
                  className="w-full rounded-xl border border-white/12 bg-white/4 p-2.5 text-left text-xs text-[#f5f1e8] hover:border-[#22d3a6]/50 cursor-pointer"
                >
                  <div className="font-semibold">Attach Telemetry & Prioritize</div>
                  <div className="text-[11px] text-[#b7b3a8]">
                    Sends custody card + dispatch confirmation
                  </div>
                </button>

                <button
                  type="button"
                  disabled={!activeThread}
                  onClick={() =>
                    sendReply(
                      "Apologies for the delay—I've applied a 20% goodwill credit code (`CORSO3D`) to your account and notified the courier.",
                      [
                        {
                          type: "promo_card",
                          title: "CORSO3D — 20% Specialist Credit",
                          subtitle: "Issued by Live Support Desk",
                          data: { code: "CORSO3D" },
                        },
                      ]
                    )
                  }
                  className="w-full rounded-xl border border-white/12 bg-white/4 p-2.5 text-left text-xs text-[#f5f1e8] hover:border-[#ff6b2c]/50 cursor-pointer"
                >
                  <div className="font-semibold">Issue 20% Credit Macro</div>
                  <div className="text-[11px] text-[#b7b3a8]">
                    Sends promo voucher card to customer
                  </div>
                </button>
              </div>
            </div>

            {effectiveLinkedOrder ? (
              <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tech text-[10px] uppercase text-[#ff6b2c]">
                    Linked Order Telemetry
                  </span>
                  <ShieldCheck className="h-4 w-4 text-[#22d3a6]" />
                </div>
                <div className="text-sm font-mono-tech font-bold text-[#f5f1e8]">
                  {effectiveLinkedOrder.id}
                </div>
                <div className="text-xs text-[#b7b3a8] space-y-1">
                  <div>Status: {effectiveLinkedOrder.status}</div>
                  <div>Temp: {effectiveLinkedOrder.currentTempC}°C (target {effectiveLinkedOrder.targetTempC}°C)</div>
                  <div>Seal: {effectiveLinkedOrder.sealCode} ({effectiveLinkedOrder.sealIntact ? "Intact" : "Alert"})</div>
                  <div>Drop: {effectiveLinkedOrder.deliveryAddress}</div>
                </div>
                <Link
                  href={`/orders/${effectiveLinkedOrder.id}`}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#ff6b2c] py-2 text-xs font-semibold text-[#08090c]"
                >
                  <Box className="h-3.5 w-3.5" />
                  <span>Inspect 3D Twin</span>
                </Link>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#11131a] p-4 text-xs text-[#7b7973] flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                <span>No order linked to selected ticket.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
