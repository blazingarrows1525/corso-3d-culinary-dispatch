"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Download,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useCorso } from "@/components/providers/CorsoProvider";
import type { AuditLogRecord } from "@/lib/types";

interface SessionInfo {
  id: string;
  isCurrent: boolean;
  userAgent: string;
  ipAddress: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export default function SecurityCenterPage() {
  const { user, refreshUser } = useCorso();
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [controls, setControls] = useState<Record<string, unknown> | null>(null);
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
        setControls(data.securityControls || null);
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
        setControls(data.securityControls || null);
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
      setBanner(`Revoked ${d.revokedCount} other active session(s).`);
      loadSecurity();
    }
  };

  const handleDemoLogin = async () => {
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "customer" }),
    });
    if (res.ok) await refreshUser();
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <ShieldCheck className="mx-auto h-10 w-10 text-ok" />
        <h1 className="font-display text-3xl font-semibold text-ink">
          Security & Privacy Vault
        </h1>
        <p className="text-sm text-ink-2">
          Sign in to inspect your revocable sessions, cryptographic audit logs,
          and GDPR personal data export.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={handleDemoLogin}
            className="rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-white cursor-pointer"
          >
            1-Click Demo Customer
          </button>
          <Link
            href="/auth"
            className="rounded-xl border border-line px-5 py-3 text-sm text-ink"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="font-mono-tech text-xs text-ok">
            Zero-Trust Defense & GDPR Compliance
          </span>
          <h1 className="mt-1 font-display text-3xl font-semibold text-ink">
            Security Posture, Sessions & Audit Ledger
          </h1>
        </div>
        <a
          href="/api/security?export=1"
          className="inline-flex items-center gap-2 rounded-xl bg-ok px-4 py-2.5 text-xs font-semibold text-white min-h-[42px]"
        >
          <Download className="h-4 w-4" />
          <span>Download GDPR Data Export (JSON)</span>
        </a>
      </div>

      {banner && (
        <div className="rounded-xl border border-ok/40 bg-ok/10 px-4 py-2.5 text-xs text-ok">
          {banner}
        </div>
      )}

      {controls && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: "Password Hashing",
              val: String(controls.passwordHashing),
              icon: KeyRound,
            },
            {
              title: "Session Transport",
              val: String(controls.sessionTransport),
              icon: Lock,
            },
            {
              title: "Evidence Integrity",
              val: String(controls.evidenceIntegrity),
              icon: ShieldCheck,
            },
            {
              title: "Payment Hygiene",
              val: String(controls.paymentHygiene),
              icon: ShieldAlert,
            },
          ].map((c) => {
            const Icon = c.icon;
            return (
              <div
                key={c.title}
                className="rounded-2xl border border-line bg-card p-4 space-y-2"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-ok">
                  <Icon className="h-4 w-4" />
                  <span>{c.title}</span>
                </div>
                <p className="text-xs text-ink-2 leading-relaxed">{c.val}</p>
              </div>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="py-10 flex justify-center text-sm text-ink-2">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          Loading security telemetry...
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Sessions */}
          <div className="lg:col-span-5 min-w-0 rounded-2xl border border-line bg-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-ink">
                Database Sessions
              </h2>
              <button
                type="button"
                onClick={handleRevokeOthers}
                className="inline-flex items-center gap-1 rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-1.5 text-xs text-bad cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Revoke Others</span>
              </button>
            </div>
            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-line bg-ink/[0.04] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tech text-xs font-semibold text-ink">
                      {s.isCurrent ? "Current Session" : s.id.slice(0, 14)}
                    </span>
                    <span
                      className={`font-mono-tech text-xs ${
                        s.revokedAt ? "text-bad" : "text-ok"
                      }`}
                    >
                      {s.revokedAt ? "REVOKED" : "ACTIVE"}
                    </span>
                  </div>
                  <div className="text-xs text-ink-3 truncate">
                    {s.ipAddress} • {s.userAgent}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Audit Logs */}
          <div className="lg:col-span-7 min-w-0 rounded-2xl border border-line bg-card p-5 space-y-4">
            <h2 className="font-display text-xl font-semibold text-ink">
              Security Audit Trail
            </h2>
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-line bg-ink/[0.04] p-3 text-xs flex flex-wrap items-start justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-mono-tech text-xs font-semibold text-heat">
                      {log.action}
                    </div>
                    <div className="text-xs text-ink-2">
                      {log.detail || `${log.resourceType}:${log.resourceId}`}
                    </div>
                  </div>
                  <div className="text-right font-mono-tech text-xs">
                    <div
                      className={
                        log.status === "success" ? "text-ok" : "text-bad"
                      }
                    >
                      {log.status.toUpperCase()}
                    </div>
                    <div className="text-ink-3">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
