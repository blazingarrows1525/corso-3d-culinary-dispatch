"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Headphones,
  Loader2,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Thermometer,
  UserCheck,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type {
  ChatAttachment,
  ChatChannel,
  ChatMessageRecord,
  ChatThreadRecord,
  MenuItem,
  OrderRecord,
  PublicUser,
} from "@/lib/types";

let optimisticCounter = 0;

function buildOptimisticMessage(params: {
  threadId: string;
  user: PublicUser;
  content: string;
  attachments: ChatAttachment[];
}): ChatMessageRecord {
  optimisticCounter += 1;
  return {
    id: `opt-${optimisticCounter}`,
    threadId: params.threadId,
    senderType: ["support_agent", "admin"].includes(params.user.role)
      ? "human_agent"
      : "customer",
    senderId: params.user.id,
    senderName: params.user.name,
    content: params.content,
    attachments: params.attachments,
    isInternalNote: false,
    createdAt: new Date().toISOString(),
  };
}

interface DualConciergeCoreProps {
  initialChannel?: ChatChannel;
  compact?: boolean;
  onNavigate?: () => void;
}

export function DualConciergeCore({
  initialChannel = "ai",
  compact = false,
  onNavigate,
}: DualConciergeCoreProps) {
  const { user, refreshUser, setInspectedDish } = useCorso();
  const [channel, setChannel] = useState<ChatChannel>(initialChannel);
  const [threads, setThreads] = useState<ChatThreadRecord[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string>("");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newTicketSubject, setNewTicketSubject] = useState("");
  const [showNewHumanForm, setShowNewHumanForm] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const [thrRes, ordRes] = await Promise.all([
          fetch("/api/chat/threads", { cache: "no-store" }),
          fetch("/api/orders", { cache: "no-store" }),
        ]);
        if (!active) return;
        if (thrRes.ok) {
          const tData = (await thrRes.json()) as { threads: ChatThreadRecord[] };
          setThreads(tData.threads || []);
        }
        if (ordRes.ok) {
          const oData = (await ordRes.json()) as { orders: OrderRecord[] };
          const list = oData.orders || [];
          setOrders(list);
          setSelectedOrderId((prev) => prev || list[0]?.id || "");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const channelThreads = threads.filter((t) => t.channel === channel);
  const activeThread =
    channelThreads.find((t) => t.id === activeThreadId) || channelThreads[0] || null;

  // Real-time SSE stream for active thread
  useEffect(() => {
    if (!user || !activeThread?.id) return;
    const es = new EventSource(`/api/chat/threads/${activeThread.id}/stream`);
    es.addEventListener("thread", (ev) => {
      try {
        const updated = JSON.parse((ev as MessageEvent).data) as ChatThreadRecord;
        setThreads((prev) => {
          const exists = prev.some((t) => t.id === updated.id);
          return exists
            ? prev.map((t) => (t.id === updated.id ? updated : t))
            : [updated, ...prev];
        });
      } catch {
        // ignore parse errors
      }
    });
    return () => {
      es.close();
    };
  }, [user, activeThread?.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread?.messages?.length, channel]);

  const handleQuickDemoCustomerLogin = async () => {
    setErrorMsg(null);
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "customer" }),
    });
    if (res.ok) {
      await refreshUser();
    } else {
      setErrorMsg("Unable to launch sandbox demo session.");
    }
  };

  const handleSendAi = async (customText?: string) => {
    const content = (customText ?? input).trim();
    if (!content || sending) return;
    setSending(true);
    setErrorMsg(null);
    const snapshot = threads;
    const prevInput = input;
    if (!customText) setInput("");

    // Optimistic append when active thread is AI
    if (activeThread?.channel === "ai" && user) {
      const optimisticMsg = buildOptimisticMessage({
        threadId: activeThread.id,
        user,
        content,
        attachments: [],
      });
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? { ...t, messages: [...(t.messages ?? []), optimisticMsg] }
            : t
        )
      );
    }

    try {
      const res = await fetch("/api/chat/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: activeThread?.channel === "ai" ? activeThread.id : undefined,
          orderId: selectedOrderId || null,
          message: content,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setThreads(snapshot);
        if (!customText) setInput(prevInput);
        setErrorMsg(data.error || "Failed to contact AI concierge");
      } else if (data.thread) {
        setThreads((prev) => {
          const exists = prev.some((t) => t.id === data.thread.id);
          return exists
            ? prev.map((t) => (t.id === data.thread.id ? data.thread : t))
            : [data.thread, ...prev];
        });
        setActiveThreadId(data.thread.id);
      }
    } catch {
      setThreads(snapshot);
      if (!customText) setInput(prevInput);
      setErrorMsg("Network error — message rolled back");
    } finally {
      setSending(false);
    }
  };

  const handleEscalateToHuman = async () => {
    if (sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      if (activeThread && activeThread.channel === "ai") {
        const res = await fetch(`/api/chat/threads/${activeThread.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "escalate_to_human",
            orderId: selectedOrderId || null,
            reason: "Customer requested live human specialist",
          }),
        });
        const data = await res.json();
        if (res.ok && data.thread) {
          setThreads((prev) => [data.thread, ...prev]);
          setChannel("human");
          setActiveThreadId(data.thread.id);
        } else {
          setErrorMsg(data.error || "Escalation failed");
        }
      } else {
        setChannel("human");
        setShowNewHumanForm(true);
      }
    } finally {
      setSending(false);
    }
  };

  const handleCreateHumanTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTicketSubject.trim() || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/chat/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "human",
          subject: newTicketSubject.trim(),
          orderId: selectedOrderId || null,
          priority: "high",
          initialMessage: input.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.thread) {
        setThreads((prev) => [data.thread, ...prev]);
        setActiveThreadId(data.thread.id);
        setNewTicketSubject("");
        setInput("");
        setShowNewHumanForm(false);
      } else {
        setErrorMsg(data.error || "Could not create ticket");
      }
    } finally {
      setSending(false);
    }
  };

  const handleSendHumanMessage = async (attachSnapshot = false) => {
    const content = input.trim();
    if ((!content && !attachSnapshot) || !activeThread || sending) return;
    setSending(true);
    setErrorMsg(null);
    const snapshot = threads;
    const prevInput = input;
    setInput("");

    const linkedOrder =
      orders.find((o) => o.id === (activeThread.orderId || selectedOrderId)) || null;
    const attachments: ChatAttachment[] =
      attachSnapshot && linkedOrder
        ? [
            {
              type: "evidence_snapshot",
              title: `Live Thermal & Seal Snapshot • ${linkedOrder.id}`,
              subtitle: `${linkedOrder.status} • ${linkedOrder.currentTempC}°C • ${linkedOrder.sealCode}`,
              data: {
                orderId: linkedOrder.id,
                sealCode: linkedOrder.sealCode,
                tempC: linkedOrder.currentTempC,
              },
            },
          ]
        : [];

    const payloadContent =
      content ||
      `Attached live 3D thermal telemetry evidence for ${linkedOrder?.id}.`;

    if (user) {
      const optimisticMsg = buildOptimisticMessage({
        threadId: activeThread.id,
        user,
        content: payloadContent,
        attachments,
      });
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? { ...t, messages: [...(t.messages ?? []), optimisticMsg] }
            : t
        )
      );
    }

    try {
      const res = await fetch(`/api/chat/threads/${activeThread.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: payloadContent,
          attachments,
        }),
      });
      const data = await res.json();
      if (res.ok && data.thread) {
        setThreads((prev) =>
          prev.map((t) => (t.id === data.thread.id ? data.thread : t))
        );
      } else {
        setThreads(snapshot);
        setInput(prevInput);
        setErrorMsg(data.error || "Failed to send message");
      }
    } catch {
      setThreads(snapshot);
      setInput(prevInput);
      setErrorMsg("Network error — message rolled back");
    } finally {
      setSending(false);
    }
  };

  const handleSimulateHumanAgentReply = async () => {
    if (!activeThread || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/chat/threads/${activeThread.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "demo_agent_ping" }),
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

  const inspectDishById = async (menuItemId: string) => {
    const res = await fetch("/api/restaurants");
    if (!res.ok) return;
    const data = (await res.json()) as { menuItems: MenuItem[] };
    const found = data.menuItems.find((m) => m.id === menuItemId);
    if (found) setInspectedDish(found);
  };

  if (!user) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="rounded-2xl border border-ok/40 bg-ok/10 p-3 text-ok">
          <ShieldCheck className="h-7 w-7" />
        </div>
        <div className="space-y-1.5 max-w-sm">
          <h3 className="font-display text-xl font-semibold text-ink">
            Authenticated Support Channel
          </h3>
          <p className="text-xs text-ink-2 leading-relaxed">
            Both AI Culinary Concierge and Live Human Support protect your orders
            behind encrypted sessions. Sign in to connect.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={handleQuickDemoCustomerLogin}
            className="rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#2b3438] min-h-[42px] cursor-pointer"
          >
            1-Click Sandboxed Demo Customer
          </button>
          <Link
            href="/auth"
            onClick={onNavigate}
            className="rounded-xl border border-line bg-ink/[0.04] px-4 py-2.5 text-xs font-medium text-ink hover:bg-ink/10 min-h-[42px] inline-flex items-center"
          >
            Sign In / Register
          </Link>
        </div>
        {errorMsg && <p className="text-xs text-bad">{errorMsg}</p>}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-paper-2">
      {/* Channel Toggle Bar */}
      <div className="border-b border-line p-3 space-y-2.5 bg-card">
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-ink/[0.04] p-1 border border-line">
          <button
            type="button"
            onClick={() => setChannel("ai")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition min-h-[38px] cursor-pointer ${
              channel === "ai"
                ? "bg-ink text-white"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>AI Concierge</span>
          </button>
          <button
            type="button"
            onClick={() => setChannel("human")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition min-h-[38px] cursor-pointer ${
              channel === "human"
                ? "bg-ok text-white"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            <Headphones className="h-3.5 w-3.5" />
            <span>Human Support</span>
          </button>
        </div>

        {/* Context Order Picker + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="font-mono-tech text-xs text-ink-3 shrink-0">
              Order:
            </span>
            <select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              aria-label="Select linked order"
              className="min-w-0 flex-1 rounded-lg border border-line bg-ink/[0.04] px-2 py-1.5 font-mono-tech text-xs text-ink focus:border-ok focus:outline-none"
            >
              <option value="">No order attached</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id} ({o.status})
                </option>
              ))}
            </select>
          </div>

          {channel === "ai" ? (
            <button
              type="button"
              onClick={handleEscalateToHuman}
              className="inline-flex items-center gap-1 rounded-lg border border-ok/40 bg-ok/10 px-2.5 py-1.5 text-xs font-medium text-ok hover:bg-ok/10 cursor-pointer"
            >
              <UserCheck className="h-3 w-3" />
              <span>Escalate to Human</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowNewHumanForm((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink/[0.04] px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-ink/10 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>New Ticket</span>
              </button>
              <Link
                href="/agent-console"
                onClick={onNavigate}
                className="inline-flex items-center gap-1 rounded-lg border border-cool/40 bg-cool/10 px-2.5 py-1.5 text-xs font-medium text-cool hover:bg-cool/10"
              >
                <span>Agent Desk</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          )}
        </div>

        {/* Human Ticket Selector if multiple */}
        {channel === "human" && channelThreads.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {channelThreads.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveThreadId(t.id)}
                className={`shrink-0 rounded-lg border px-2.5 py-1 text-xs transition cursor-pointer ${
                  activeThread?.id === t.id
                    ? "border-ok bg-ok/10 text-ok"
                    : "border-line bg-ink/[0.04] text-ink-2 hover:text-ink"
                }`}
              >
                {t.subject.slice(0, 26)}
                {t.subject.length > 26 ? "…" : ""}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* New Human Ticket Form */}
      {channel === "human" && (showNewHumanForm || channelThreads.length === 0) && (
        <form
          onSubmit={handleCreateHumanTicket}
          className="border-b border-line bg-card p-3 space-y-2"
        >
          <div className="font-mono-tech text-xs text-ok">
            Open Live Human Support Ticket
          </div>
          <input
            type="text"
            required
            value={newTicketSubject}
            onChange={(e) => setNewTicketSubject(e.target.value)}
            placeholder="Subject (e.g. Delivery instructions or temperature issue)"
            className="w-full rounded-lg border border-line bg-ink/[0.04] px-3 py-2 text-xs text-ink placeholder:text-ink-3 focus:border-ok focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            {channelThreads.length > 0 && (
              <button
                type="button"
                onClick={() => setShowNewHumanForm(false)}
                className="rounded-lg border border-line px-3 py-1.5 text-xs text-ink-2 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={sending}
              className="rounded-lg bg-ok px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Start Human Chat
            </button>
          </div>
        </form>
      )}

      {/* Human Live Status Banner */}
      {channel === "human" && activeThread && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-card px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2 text-ink-2">
            <span className="h-2 w-2 rounded-full bg-ok animate-pulse" />
            <span>
              {activeThread.assignedAgentName
                ? `Connected: ${activeThread.assignedAgentName}`
                : "Queued for Live Specialist (SSE Active)"}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSimulateHumanAgentReply}
            disabled={sending}
            className="rounded-md border border-ok/40 bg-ok/10 px-2 py-1 font-mono-tech text-xs text-ok hover:bg-ok/10 cursor-pointer"
          >
            Simulate Agent Reply
          </button>
        </div>
      )}

      {/* Messages Feed */}
      <div
        className={`flex-1 overflow-y-auto p-3.5 space-y-3 ${
          compact ? "max-h-[420px]" : ""
        }`}
      >
        {loading && !activeThread && (
          <div className="flex items-center justify-center py-8 text-xs text-ink-2">
            <Loader2 className="h-4 w-4 animate-spin mr-2" />
            Loading encrypted conversation...
          </div>
        )}

        {!loading && channel === "ai" && !activeThread && (
          <div className="rounded-2xl border border-line bg-ink/[0.04] p-4 text-xs text-ink-2 space-y-2">
            <div className="flex items-center gap-2 text-heat font-semibold">
              <Sparkles className="h-4 w-4" />
              <span>CORSO AI Culinary & Dispatch Concierge</span>
            </div>
            <p>
              Ask about live order telemetry, 3D dish macros & allergens, promo
              codes, or request instant escalation to a Human Support Specialist.
            </p>
          </div>
        )}

        {activeThread?.messages?.map((msg) => {
          const isCustomer = msg.senderType === "customer";
          const isSystem = msg.senderType === "system";
          if (isSystem) {
            return (
              <div
                key={msg.id}
                className="rounded-xl border border-line bg-ink/[0.04] px-3 py-2 text-center text-xs text-ink-2"
              >
                {msg.content}
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isCustomer ? "items-end" : "items-start"}`}
            >
              <div className="mb-1 flex items-center gap-1.5 text-xs font-mono-tech text-ink-3">
                {msg.senderType === "ai" && <Bot className="h-3 w-3 text-heat" />}
                {msg.senderType === "human_agent" && (
                  <UserCheck className="h-3 w-3 text-ok" />
                )}
                <span>{msg.senderName}</span>
              </div>

              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                  isCustomer
                    ? "bg-ink text-white font-medium"
                    : msg.senderType === "human_agent"
                      ? "border border-ok/40 bg-card text-ink"
                      : "border border-line bg-card text-ink"
                }`}
              >
                {msg.content}
              </div>

              {/* Rich Interactive Attachments */}
              {msg.attachments && msg.attachments.length > 0 && (
                <div className="mt-2 w-full max-w-[90%] space-y-1.5">
                  {msg.attachments.map((att, idx) => (
                    <div
                      key={`${msg.id}-att-${idx}`}
                      className="rounded-xl border border-line bg-card p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-ink">
                            {att.title}
                          </div>
                          {att.subtitle && (
                            <div className="text-xs text-ink-2">
                              {att.subtitle}
                            </div>
                          )}
                        </div>
                        {att.type === "dish_card" &&
                          typeof att.data.menuItemId === "string" && (
                            <button
                              type="button"
                              onClick={() =>
                                inspectDishById(String(att.data.menuItemId))
                              }
                              className="shrink-0 rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                            >
                              Inspect 3D
                            </button>
                          )}
                        {att.type === "order_card" &&
                          typeof att.data.orderId === "string" && (
                            <Link
                              href={`/orders/${String(att.data.orderId)}`}
                              onClick={onNavigate}
                              className="shrink-0 rounded-lg bg-ok px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Open 3D Tracker
                            </Link>
                          )}
                        {att.type === "evidence_snapshot" &&
                          typeof att.data.orderId === "string" && (
                            <Link
                              href={`/orders/${String(att.data.orderId)}`}
                              onClick={onNavigate}
                              className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-ok/40 px-2 py-1 text-xs text-ok"
                            >
                              <Thermometer className="h-3 w-3" />
                              <span>View Proof</span>
                            </Link>
                          )}
                        {att.type === "handoff_action" && (
                          <button
                            type="button"
                            onClick={handleEscalateToHuman}
                            className="shrink-0 rounded-lg bg-ok px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                          >
                            Connect Human
                          </button>
                        )}
                        {att.type === "promo_card" && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-warn/10 px-2 py-1 font-mono-tech text-xs text-warn">
                            <CheckCircle2 className="h-3 w-3" />
                            Active
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* Quick Suggestions for AI */}
      {channel === "ai" && (
        <div className="flex flex-wrap gap-1.5 border-t border-line px-3.5 py-2 bg-card">
          {[
            "Where is my order & temp?",
            "High protein 3D dishes",
            "Active promo codes?",
            "Talk to human agent",
          ].map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleSendAi(chip)}
              disabled={sending}
              className="rounded-lg border border-line bg-ink/[0.04] px-2.5 py-1 text-xs text-ink-2 hover:border-line-strong hover:text-ink transition cursor-pointer"
            >
              {chip}
            </button>
          ))}
        </div>
      )}

      {errorMsg && (
        <div className="px-3.5 py-1.5 text-xs text-bad bg-bad/10 border-t border-bad/40">
          {errorMsg}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (channel === "ai") {
            handleSendAi();
          } else {
            handleSendHumanMessage(false);
          }
        }}
        className="border-t border-line p-3 bg-card flex items-center gap-2"
      >
        {channel === "human" && activeThread && selectedOrderId && (
          <button
            type="button"
            onClick={() => handleSendHumanMessage(true)}
            disabled={sending}
            title="Attach live 3D thermal telemetry snapshot"
            aria-label="Attach thermal evidence snapshot"
            className="rounded-xl border border-line bg-ink/[0.04] p-2.5 text-ok hover:bg-ink/10 min-h-[42px] min-w-[42px] flex items-center justify-center cursor-pointer"
          >
            <Paperclip className="h-4 w-4" />
          </button>
        )}
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={channel === "human" && !activeThread}
          placeholder={
            channel === "ai"
              ? "Ask CORSO AI about orders, 3D dishes, promos..."
              : activeThread
                ? "Message human specialist in real time..."
                : "Create a ticket above to message human support..."
          }
          className="flex-1 min-w-0 rounded-xl border border-line bg-ink/[0.04] px-3.5 py-2.5 text-xs text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none min-h-[42px]"
        />
        <button
          type="submit"
          disabled={sending || (channel === "human" && !activeThread) || !input.trim()}
          aria-label="Send message"
          className="rounded-xl bg-ink px-3.5 py-2.5 text-white font-semibold hover:bg-[#2b3438] disabled:opacity-45 min-h-[42px] min-w-[42px] flex items-center justify-center cursor-pointer"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </form>
    </div>
  );
}
