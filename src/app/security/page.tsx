"use client";

import { useCallback, useEffect, useState } from "react";
import { SignInPrompt } from "@/components/layout/SignInPrompt";
import { useCorso } from "@/components/providers/CorsoProvider";
import { STATUS_LABEL } from "@/lib/order-status";
import type { AuditLogRecord, OrderStatus } from "@/lib/types";

interface SessionInfo {
  id: string;
  isCurrent: boolean;
  userAgent: string;
  ipAddress: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

const PROMISES: Array<[string, string]> = [
  ["Your password", "Kept only as a salted scrypt hash. Nobody here can read it."],
  ["Staying signed in", "A signed cookie that scripts on the page can\u2019t reach. Cancel it below whenever you like."],
  ["Delivery records", "Each step is signed together with the one before, so an edit made later always shows."],
  ["Your card", "We keep the last four digits and nothing else."],
];

/** "Chrome on Windows" from a browser's long description of itself. */
function device(userAgent: string): string {
  const browser = [["Edg/", "Edge"], ["OPR/", "Opera"], ["Firefox/", "Firefox"], ["Chrome/", "Chrome"], ["Safari/", "Safari"]].find(([k]) => userAgent.includes(k));
  const system = [["iPhone", "iPhone"], ["iPad", "iPad"], ["Android", "Android"], ["Windows", "Windows"], ["Mac OS", "Mac"], ["Linux", "Linux"]].find(([k]) => userAgent.includes(k));
  return [browser?.[1] ?? "A browser", system && `on ${system[1]}`].filter(Boolean).join(" ");
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const EVENTS: Record<string, string> = {
  AUTH_LOGIN_SUCCESS: "Signed in",
  AUTH_LOGIN_FAILED: "Failed sign-in",
  AUTH_LOGIN_RATE_LIMITED: "Sign-in paused",
  AUTH_LOGOUT: "Signed out",
  AUTH_REGISTER_SUCCESS: "Account created",
  CHAT_ESCALATED_TO_HUMAN: "Asked for a person",
  CHAT_THREAD_CREATED: "Wrote to us",
  DELIVERY_OTP_LOCKED: "Delivery locked",
  DELIVERY_OTP_MISMATCH: "Wrong delivery code",
  DEMO_SANDBOX_LOGIN: "Demo account opened",
  GDPR_DATA_EXPORTED: "Data downloaded",
  ORDER_CREATED: "Order placed",
  ORDER_TRANSITION_ROLE_DENIED: "Change refused",
  RBAC_FORBIDDEN: "Not allowed",
  SESSIONS_REVOKED_OTHER: "Other devices signed out",
};
const plain = (action: string) => {
  const stage = STATUS_LABEL[action.replace("ORDER_STAGE_", "") as OrderStatus];
  if (EVENTS[action] ?? stage) return EVENTS[action] ?? `Order ${stage.toLowerCase()}`;
  const words = action.toLowerCase().replaceAll(/[._]/g, " ");
  return words[0].toUpperCase() + words.slice(1);
};

export default function SecurityCenterPage() {
  const { user, authLoading } = useCorso();
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const loading = Boolean(user) && loadedUserId !== user?.id;

  const loadSecurity = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/security", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions || []);
        setAuditLogs(data.auditLogs || []);
      }
    } finally {
      setLoadedUserId(user.id);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetch("/api/security", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setSessions(data.sessions || []);
        setAuditLogs(data.auditLogs || []);
      })
      .finally(() => {
        if (active) setLoadedUserId(user.id);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const handleRevokeOthers = async () => {
    const res = await fetch("/api/security", { method: "DELETE" });
    if (res.ok) {
      const d = await res.json();
      setBanner(d.revokedCount === 1 ? "One other device was signed out." : `${d.revokedCount} other devices were signed out.`);
      loadSecurity();
    }
  };

  if (!user) {
    return (
      <div className="wrap py-20 lg:py-28">
        {authLoading ? (
          <h1 className="title-lg">Security</h1>
        ) : (
          <SignInPrompt title="Security">
            <p>See every device that is signed in, everything that has happened on your account, and take a copy of it all.</p>
          </SignInPrompt>
        )}
      </div>
    );
  }

  return (
    <div className="wrap space-y-16 pb-24 pt-10 lg:pt-16">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <h1 className="title-xl">Security</h1>
        <a href="/api/security?export=1" className="btn btn-ink">
          Download my data
        </a>
      </div>

      <section aria-labelledby="keep-title">
        <h2 id="keep-title" className="title-md mb-5">
          How we look after it
        </h2>
        <dl className="grid gap-x-12 border-t border-line sm:grid-cols-2">
          {PROMISES.map(([name, how]) => (
            <div key={name} className="border-b border-line py-4">
              <dt className="font-semibold">{name}</dt>
              <dd className="mt-1 text-ink-2">{how}</dd>
            </div>
          ))}
        </dl>
      </section>

      {loading ? (
        <p role="status" className="min-h-[30vh] text-ink-2">
          Loading your account history
        </p>
      ) : (
        <div className="grid gap-14 lg:grid-cols-[1fr_1.3fr] lg:gap-20">
          <section aria-labelledby="devices-title" className="min-w-0">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
              <h2 id="devices-title" className="title-md">
                Signed-in devices
              </h2>
              <button type="button" onClick={handleRevokeOthers} className="btn btn-line min-h-11">
                Sign out the others
              </button>
            </div>
            <p role="status" className={banner ? "mb-4 rounded-lg bg-ok/10 px-4 py-3 font-medium text-ok" : "sr-only"}>
              {banner}
            </p>
            <ul className="border-t border-line">
              {sessions.map((s) => (
                <li key={s.id} className={`flex justify-between gap-4 border-b border-line py-3 ${s.revokedAt ? "text-ink-3" : ""}`}>
                  <span>
                    <strong className="block">{device(s.userAgent)}</strong>
                    <span className="text-sm">since {when(s.createdAt)}</span>
                  </span>
                  <span className="shrink-0">{s.revokedAt ? "Signed out" : s.isCurrent ? "This one" : "Active"}</span>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="history-title" className="min-w-0">
            <h2 id="history-title" className="title-md mb-5">
              What has happened
            </h2>
            <ul className="max-h-[560px] overflow-y-auto border-t border-line" tabIndex={0} aria-labelledby="history-title">
              {auditLogs.map((log) => (
                <li key={log.id} className="grid gap-x-6 border-b border-line py-3 pr-3 sm:grid-cols-[1fr_auto]">
                  <span>
                    <strong>{plain(log.action)}</strong>
                    {log.status !== "success" && <span className="ml-2 font-semibold text-bad">Refused</span>}
                    {log.detail && <span className="block text-ink-2">{log.detail}</span>}
                  </span>
                  <time dateTime={log.createdAt} className="text-sm tabular-nums text-ink-2">
                    {when(log.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
