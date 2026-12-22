"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Temp } from "@/components/marketplace/DishCard";
import { useCorso } from "@/components/providers/CorsoProvider";
import { STATUS_LABEL } from "@/lib/order-status";
import type { ChatAttachment, ChatThreadRecord, OrderRecord } from "@/lib/types";

const PRIORITY: Record<string, string> = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" };
const THREAD_STATUS = (s: string) => s.replaceAll("_", " ");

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
      <div className="wrap space-y-6 py-20 lg:py-28">
        <h1 className="title-lg">Support desk</h1>
        <p className="lead">
          This is where our support team answers customers. You need a staff account to open it
          {user ? `, and ${user.name} is a ${user.role.replace("_", " ")} account.` : "."}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/auth" className="btn btn-ink">
            Sign in as staff
          </Link>
          <Link href="/support" className="btn btn-line">
            I need help
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap space-y-8 pb-20 pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="title-lg">Support desk</h1>
        <button type="button" onClick={loadThreads} className="btn btn-line">
          Refresh
        </button>
      </div>

      {loading ? (
        <p role="status" className="min-h-[50vh] text-ink-2">
          Loading conversations
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_1fr_280px]">
          <nav aria-label="Conversations" className="min-w-0">
            <p className="mb-3 text-ink-2">{threads.length === 1 ? "1 conversation" : `${threads.length} conversations`}</p>
            <ul className="max-h-[600px] space-y-2 overflow-y-auto">
              {threads.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    aria-current={activeThread?.id === t.id || undefined}
                    className="w-full cursor-pointer rounded-lg border border-line bg-card p-3.5 text-left hover:border-line-strong aria-[current]:border-ink aria-[current]:shadow-[inset_0_0_0_1px_var(--ink)]"
                  >
                    <strong className="block truncate">{t.subject}</strong>
                    <span className="block truncate text-ink-2">{t.customerName}</span>
                    <span className="mt-1 block text-sm">
                      <span className={t.priority === "urgent" ? "font-semibold text-bad" : ""}>{PRIORITY[t.priority] ?? t.priority}</span>, {THREAD_STATUS(t.status)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <section className="flex h-[640px] min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-card" aria-label="Conversation">
            {!activeThread ? (
              <p className="m-auto text-ink-2">Pick a conversation.</p>
            ) : (
              <>
                <div className="space-y-3 border-b border-line p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="title-md">{activeThread.subject}</h2>
                      <p className="text-ink-2">
                        {activeThread.customerName}, {activeThread.customerEmail}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => handleThreadAction("claim")} className="btn btn-line min-h-10 px-3">
                        Take it
                      </button>
                      <button type="button" onClick={() => handleThreadAction("set_priority", "urgent")} className="btn btn-line min-h-10 px-3">
                        Mark urgent
                      </button>
                      <button type="button" onClick={() => handleThreadAction(activeThread.status === "resolved" ? "reopen" : "resolve")} className="btn btn-line min-h-10 px-3">
                        {activeThread.status === "resolved" ? "Reopen" : "Resolve"}
                      </button>
                    </div>
                  </div>
                  {activeThread.handoffSummary && (
                    <p className="rounded-lg bg-paper-2 px-3.5 py-2.5">
                      <strong>From the assistant.</strong> {activeThread.handoffSummary}
                    </p>
                  )}
                </div>
                <div className="flex-1 space-y-4 overflow-y-auto p-5" tabIndex={0} aria-label="Messages">
                  {activeThread.messages?.map((m) =>
                    m.senderType === "system" ? (
                      <p key={m.id} className="text-center text-sm text-ink-2">
                        {m.content}
                      </p>
                    ) : (
                      <div key={m.id} className={`flex flex-col ${m.senderType === "human_agent" ? "items-end" : "items-start"}`}>
                        <span className="mb-1 text-sm text-ink-2">
                          {m.senderName}
                          {m.isInternalNote && ", staff only"}
                        </span>
                        <p className={`max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 ${m.isInternalNote ? "border border-dashed border-warn bg-warn/10" : m.senderType === "human_agent" ? "bg-ink text-white" : "bg-paper-2"}`}>{m.content}</p>
                      </div>
                    )
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendReply();
                  }}
                  className="space-y-3 border-t border-line p-4"
                >
                  <label className="inline-flex min-h-8 cursor-pointer items-center gap-2.5">
                    <input type="checkbox" checked={internalNote} onChange={(e) => setInternalNote(e.target.checked)} className="h-5 w-5 accent-ink" />
                    Note for staff only
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      aria-label={internalNote ? "Staff note" : "Reply"}
                      placeholder={internalNote ? "Only staff will see this" : `Write to ${activeThread.customerName}`}
                      className="min-h-12 min-w-0 flex-1 rounded-lg border border-line-strong bg-card px-3.5 placeholder:text-ink-3"
                    />
                    <button type="submit" disabled={sending || !replyText.trim()} className="btn btn-ink">
                      Send
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>

          <aside className="min-w-0 space-y-8">
            <section aria-labelledby="quick-title">
              <h2 id="quick-title" className="mb-3 font-semibold">
                Quick replies
              </h2>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={!activeThread}
                  onClick={() =>
                    sendReply(
                      "I have checked your box and asked the rider to come straight to you. Its latest reading is attached.",
                      effectiveLinkedOrder
                        ? [
                            {
                              type: "evidence_snapshot",
                              title: `Latest reading, ${effectiveLinkedOrder.id}`,
                              subtitle: `${effectiveLinkedOrder.currentTempC} °C, seal ${effectiveLinkedOrder.sealCode}`,
                              data: { orderId: effectiveLinkedOrder.id },
                            },
                          ]
                        : []
                    )
                  }
                  className="w-full cursor-pointer rounded-lg border border-line-strong p-3.5 text-left hover:border-ink"
                >
                  <strong className="block">Send the latest reading</strong>
                  <span className="text-ink-2">With a word that the rider is on it</span>
                </button>
                <button
                  type="button"
                  disabled={!activeThread}
                  onClick={() =>
                    sendReply("I am sorry about the wait. Here is 20% off your next order.", [
                      { type: "promo_card", title: "CORSO3D", subtitle: "20% off your next order", data: { code: "CORSO3D" } },
                    ])
                  }
                  className="w-full cursor-pointer rounded-lg border border-line-strong p-3.5 text-left hover:border-ink"
                >
                  <strong className="block">Apologise with 20% off</strong>
                  <span className="text-ink-2">Sends the code CORSO3D</span>
                </button>
              </div>
            </section>
            {effectiveLinkedOrder && (
              <section aria-labelledby="linked-title">
                <h2 id="linked-title" className="mb-3 font-semibold">
                  Their order
                </h2>
                <p>
                  {STATUS_LABEL[effectiveLinkedOrder.status]}, <Temp c={effectiveLinkedOrder.currentTempC} />
                </p>
                <p className="mt-1 text-ink-2">
                  {effectiveLinkedOrder.restaurantName} to {effectiveLinkedOrder.deliveryAddress}. Seal{" "}
                  {effectiveLinkedOrder.sealIntact ? "unbroken" : "reported broken"}.
                </p>
                <Link href={`/orders/${effectiveLinkedOrder.id}`} className="btn btn-line mt-4">
                  Open the order
                </Link>
              </section>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
