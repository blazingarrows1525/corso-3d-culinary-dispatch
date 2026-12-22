"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import { STATUS_LABEL } from "@/lib/order-status";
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
  const listRef = useRef<HTMLDivElement>(null);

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
    // Only the message list moves. Scrolling the last message into view would drag the whole page along.
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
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
      setErrorMsg("The demo account could not be opened. Try again in a moment.");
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
        setErrorMsg(data.error || "The assistant did not answer. Try again in a moment.");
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
      setErrorMsg("The network dropped, so your message was not sent.");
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
            reason: "Asked for a person",
          }),
        });
        const data = await res.json();
        if (res.ok && data.thread) {
          setThreads((prev) => [data.thread, ...prev]);
          setChannel("human");
          setActiveThreadId(data.thread.id);
        } else {
          setErrorMsg(data.error || "We could not pass this on. Try again in a moment.");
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
        setErrorMsg(data.error || "That message did not go through.");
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
              title: `Latest reading, ${linkedOrder.id}`,
              subtitle: `${STATUS_LABEL[linkedOrder.status]}, ${linkedOrder.currentTempC} °C, seal ${linkedOrder.sealCode}`,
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
      `Here is the latest reading for ${linkedOrder?.id}.`;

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
        setErrorMsg(data.error || "That message did not go through.");
      }
    } catch {
      setThreads(snapshot);
      setInput(prevInput);
      setErrorMsg("The network dropped, so your message was not sent.");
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
      <div className="flex h-full flex-col justify-center gap-5 bg-card p-6 lg:p-10">
        <h2 className="title-md">Sign in to talk to us</h2>
        <p className="text-ink-2">We answer about your orders, so we need to know they are yours.</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={handleQuickDemoCustomerLogin} className="btn btn-ink">
            Use a demo account
          </button>
          <Link href="/auth" onClick={onNavigate} className="btn btn-line">
            Sign in
          </Link>
        </div>
        {errorMsg && (
          <p role="alert" className="text-bad">
            {errorMsg}
          </p>
        )}
      </div>
    );
  }

  const human = channel === "human";
  return (
    <div className="flex h-full flex-col bg-card">
      <div className="space-y-3 border-b border-line p-4">
        <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-ink" role="group" aria-label="Talk to">
          {(
            [
              ["ai", "Assistant"],
              ["human", "A person"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={channel === id} onClick={() => setChannel(id)} className="min-h-11 cursor-pointer font-semibold aria-pressed:bg-ink aria-pressed:text-white">
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-ink-2">About</span>
            <select value={selectedOrderId} onChange={(e) => setSelectedOrderId(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-line-strong bg-card px-2.5">
              <option value="">nothing in particular</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.items[0]?.name ?? o.id}, {STATUS_LABEL[o.status].toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          {human && channelThreads.length > 0 && (
            <button type="button" onClick={() => setShowNewHumanForm((v) => !v)} className="link min-h-11 shrink-0 cursor-pointer font-semibold">
              New message
            </button>
          )}
        </div>
        {human && channelThreads.length > 1 && (
          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Your conversations">
            {channelThreads.map((t) => (
              <button key={t.id} type="button" aria-pressed={activeThread?.id === t.id} onClick={() => setActiveThreadId(t.id)} className="min-h-10 max-w-52 shrink-0 cursor-pointer truncate rounded-lg border border-line px-3 text-sm aria-pressed:border-ink aria-pressed:font-semibold">
                {t.subject}
              </button>
            ))}
          </div>
        )}
      </div>

      {human && (showNewHumanForm || channelThreads.length === 0) && (
        <form onSubmit={handleCreateHumanTicket} className="space-y-3 border-b border-line bg-paper-2 p-4">
          <label className="block">
            <span className="mb-1.5 block font-semibold">What is it about?</span>
            <input type="text" required value={newTicketSubject} onChange={(e) => setNewTicketSubject(e.target.value)} placeholder="The soup had spilled" className="min-h-12 w-full rounded-lg border border-line-strong bg-card px-3.5 placeholder:text-ink-3" />
          </label>
          <button type="submit" disabled={sending} className="btn btn-ink">
            Start the conversation
          </button>
        </form>
      )}

      {human && activeThread && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-line px-4 py-2">
          <p className="text-ink-2">{activeThread.assignedAgentName ? `You are talking to ${activeThread.assignedAgentName}.` : "In the queue. Someone will join you here."}</p>
          <button type="button" onClick={handleSimulateHumanAgentReply} disabled={sending} className="link min-h-10 cursor-pointer text-sm font-semibold">
            Demo: make them reply
          </button>
        </div>
      )}

      <div ref={listRef} className={`flex-1 space-y-4 overflow-y-auto p-4 ${compact ? "max-h-[420px]" : ""}`} tabIndex={0} aria-label="Messages" aria-live="polite">
        {loading && !activeThread && <p className="py-8 text-center text-ink-2">Opening your messages</p>}
        {!loading && !human && !activeThread && (
          <p className="max-w-[46ch] text-lg">Hello. I can tell you where your food is, how hot it is, what is in a dish, or fetch a person.</p>
        )}
        {activeThread?.messages?.map((msg) => {
          if (msg.senderType === "system") {
            return (
              <p key={msg.id} className="text-center text-sm text-ink-2">
                {msg.content}
              </p>
            );
          }
          const mine = msg.senderType === "customer";
          return (
            <div key={msg.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
              {!mine && <span className="mb-1 text-sm text-ink-2">{msg.senderName}</span>}
              <p className={`max-w-[88%] whitespace-pre-line rounded-2xl px-4 py-2.5 ${mine ? "bg-ink text-white" : "bg-paper-2"}`}>
                {/* Older replies used **bold**; show the words without the asterisks. */}
                {msg.content.replaceAll("**", "").replaceAll("`", "")}
              </p>
              {msg.attachments?.map((att, i) => (
                <div key={i} className="mt-2 flex w-full max-w-[88%] items-center justify-between gap-3 rounded-lg border border-line-strong px-4 py-3">
                  <span className="min-w-0">
                    <strong className="block">{att.title}</strong>
                    {att.subtitle && <span className="text-ink-2">{att.subtitle}</span>}
                  </span>
                  {att.type === "dish_card" && typeof att.data.menuItemId === "string" && (
                    <button type="button" onClick={() => inspectDishById(String(att.data.menuItemId))} className="btn btn-line min-h-10 shrink-0 px-3">
                      Look
                    </button>
                  )}
                  {(att.type === "order_card" || att.type === "evidence_snapshot") && typeof att.data.orderId === "string" && (
                    <Link href={`/orders/${String(att.data.orderId)}`} onClick={onNavigate} className="btn btn-line min-h-10 shrink-0 px-3">
                      Open
                    </Link>
                  )}
                  {att.type === "handoff_action" && (
                    <button type="button" onClick={handleEscalateToHuman} className="btn btn-ink min-h-10 shrink-0 px-3">
                      Get a person
                    </button>
                  )}
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {!human && (
        <div className="flex flex-wrap gap-2 px-4 pb-3" role="group" aria-label="Quick questions">
          {["Where is my order?", "What is high in protein?", "Any promo codes?"].map((q) => (
            <button key={q} type="button" onClick={() => handleSendAi(q)} disabled={sending} className="min-h-10 cursor-pointer rounded-lg border border-line-strong px-3 text-sm hover:border-ink">
              {q}
            </button>
          ))}
          <button type="button" onClick={handleEscalateToHuman} disabled={sending} className="min-h-10 cursor-pointer rounded-lg border border-line-strong px-3 text-sm hover:border-ink">
            Get me a person
          </button>
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="bg-bad/10 px-4 py-2.5 text-bad">
          {errorMsg}
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (human) handleSendHumanMessage(false);
          else handleSendAi();
        }}
        className="flex flex-wrap items-center gap-2 border-t border-line p-4"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={human && !activeThread}
          aria-label="Message"
          placeholder={human ? "Write to us" : "Ask anything about your food"}
          className="min-h-12 min-w-0 flex-1 rounded-lg border border-line-strong bg-card px-3.5 placeholder:text-ink-3"
        />
        <button type="submit" disabled={sending || (human && !activeThread) || !input.trim()} aria-label="Send message" className="btn btn-ink min-w-12 px-3.5">
          <Send className="h-5 w-5" aria-hidden="true" />
        </button>
        {human && activeThread && selectedOrderId && (
          <button type="button" onClick={() => handleSendHumanMessage(true)} disabled={sending} className="link min-h-10 w-full cursor-pointer text-left text-sm font-semibold">
            Attach the latest temperature reading
          </button>
        )}
      </form>
    </div>
  );
}
