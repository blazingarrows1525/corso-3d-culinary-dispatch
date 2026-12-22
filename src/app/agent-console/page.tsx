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
  const { user } = useCorso();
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
        <div className="mx-auto w-fit rounded-2xl border border-ok/40 bg-ok/10 p-4 text-ok">
          <Lock className="h-8 w-8" />
        </div>
        <h1 className="font-display text-3xl font-semibold text-ink">
          Human Support Agent Workbench (RBAC Protected)
        </h1>
        <p className="text-sm text-ink-2">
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
          <Link
            href="/auth"
            className="rounded-xl bg-ok px-5 py-3 text-sm font-semibold text-white hover:bg-[#084f3a]"
          >
            Sign In with Operator Credentials
          </Link>
          <Link
            href="/support"
            className="rounded-xl border border-line px-5 py-3 text-sm text-ink"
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
          <span className="font-mono-tech text-xs text-ok">
            Live Specialist Workbench • {user?.name}
          </span>
          <h1 className="mt-1 font-display text-3xl font-semibold text-ink">
            Human Support Agent Console
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadThreads}
            className="rounded-xl border border-line bg-ink/[0.04] px-4 py-2 text-xs text-ink hover:bg-ink/10 cursor-pointer"
          >
            Refresh Queue
          </button>
          <Link
            href="/support"
            className="rounded-xl border border-line-strong bg-ink/8 px-4 py-2 text-xs text-heat"
          >
            Customer View
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center text-sm text-ink-2">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          Loading escalated & live human queue...
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Queue List */}
          <div className="lg:col-span-3 min-w-0 rounded-2xl border border-line bg-card p-4 space-y-3">
            <div className="font-mono-tech text-xs text-ink-2">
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
                      ? "border-ok bg-ok/10"
                      : "border-line bg-ink/[0.04] hover:border-line-strong"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono-tech text-xs text-heat">
                      {t.priority}
                    </span>
                    <span className="font-mono-tech text-xs text-ok">
                      {t.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="mt-1 font-semibold text-xs text-ink truncate">
                    {t.subject}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-2">
                    {t.customerName} {t.orderId ? `• ${t.orderId}` : ""}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Active Chat Conversation */}
          <div className="lg:col-span-6 min-w-0 flex h-[620px] flex-col rounded-2xl border border-line bg-paper-2 overflow-hidden">
            {!activeThread ? (
              <div className="flex-1 flex items-center justify-center text-sm text-ink-3">
                Select a ticket from the queue.
              </div>
            ) : (
              <>
                <div className="border-b border-line bg-card p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-sm text-ink">
                        {activeThread.subject}
                      </h2>
                      <div className="text-xs text-ink-2">
                        Customer: {activeThread.customerName} ({activeThread.customerEmail})
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleThreadAction("claim")}
                        className="min-h-[32px] rounded-lg border border-ok/40 bg-ok/10 px-2.5 py-1 text-xs font-medium text-ok cursor-pointer"
                      >
                        Claim
                      </button>
                      <button
                        type="button"
                        onClick={() => handleThreadAction("set_priority", "urgent")}
                        className="min-h-[32px] rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-1 text-xs font-medium text-warn cursor-pointer"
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
                        className="min-h-[32px] rounded-lg border border-line bg-ink/[0.04] px-2.5 py-1 text-xs text-ink cursor-pointer"
                      >
                        {activeThread.status === "resolved" ? "Reopen" : "Resolve"}
                      </button>
                    </div>
                  </div>

                  {activeThread.handoffSummary && (
                    <div className="rounded-xl border border-line-strong bg-ink/8 p-2.5 text-xs text-ink">
                      <span className="font-mono-tech text-xs text-heat mr-1.5">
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
                          className="rounded-lg bg-ink/[0.04] px-3 py-1.5 text-center text-xs text-ink-3"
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
                        <span className="mb-1 font-mono-tech text-xs text-ink-3">
                          {m.senderName}
                          {m.isInternalNote ? " • INTERNAL NOTE (PRIVATE)" : ""}
                        </span>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            m.isInternalNote
                              ? "border border-warn/40 bg-card text-warn"
                              : isAgent
                                ? "bg-ok text-white font-medium"
                                : "border border-line bg-card text-ink"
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
                  className="border-t border-line bg-card p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-ink-2">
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
                      className="flex-1 rounded-xl border border-line bg-ink/[0.04] px-3.5 py-2.5 text-xs text-ink focus:border-ok focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sending || !replyText.trim()}
                      className="rounded-xl bg-ok px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer inline-flex items-center gap-1.5"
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
            <div className="rounded-2xl border border-line bg-card p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-ok">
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
                  className="w-full rounded-xl border border-line bg-ink/[0.04] p-2.5 text-left text-xs text-ink hover:border-ok/40 cursor-pointer"
                >
                  <div className="font-semibold">Attach Telemetry & Prioritize</div>
                  <div className="text-xs text-ink-2">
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
                  className="w-full rounded-xl border border-line bg-ink/[0.04] p-2.5 text-left text-xs text-ink hover:border-line-strong cursor-pointer"
                >
                  <div className="font-semibold">Issue 20% Credit Macro</div>
                  <div className="text-xs text-ink-2">
                    Sends promo voucher card to customer
                  </div>
                </button>
              </div>
            </div>

            {effectiveLinkedOrder ? (
              <div className="rounded-2xl border border-line bg-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tech text-xs text-heat">
                    Linked Order Telemetry
                  </span>
                  <ShieldCheck className="h-4 w-4 text-ok" />
                </div>
                <div className="text-sm font-mono-tech font-bold text-ink">
                  {effectiveLinkedOrder.id}
                </div>
                <div className="text-xs text-ink-2 space-y-1">
                  <div>Status: {effectiveLinkedOrder.status}</div>
                  <div>Temp: {effectiveLinkedOrder.currentTempC}°C (target {effectiveLinkedOrder.targetTempC}°C)</div>
                  <div>Seal: {effectiveLinkedOrder.sealCode} ({effectiveLinkedOrder.sealIntact ? "Intact" : "Alert"})</div>
                  <div>Drop: {effectiveLinkedOrder.deliveryAddress}</div>
                </div>
                <Link
                  href={`/orders/${effectiveLinkedOrder.id}`}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-ink py-2 text-xs font-semibold text-white"
                >
                  <Box className="h-3.5 w-3.5" />
                  <span>Inspect 3D Twin</span>
                </Link>
              </div>
            ) : (
              <div className="rounded-2xl border border-line bg-card p-4 text-xs text-ink-3 flex items-center gap-2">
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
