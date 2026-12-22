"use client";

import Link from "next/link";
import { useState } from "react";
import { useCorso } from "@/components/providers/CorsoProvider";

/** The same door on every page that needs an account: try the demo, or sign in. */
export function SignInPrompt({
  title,
  children,
  role = "customer",
  demoLabel = "Try it with a demo account",
}: {
  title: string;
  children: React.ReactNode;
  role?: "customer" | "courier";
  demoLabel?: string;
}) {
  const { refreshUser } = useCorso();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  const demo = async () => {
    setState("busy");
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    }).catch(() => null);
    if (res?.ok) await refreshUser();
    setState(res?.ok ? "idle" : "failed");
  };

  return (
    <div className="space-y-6">
      <h1 className="title-lg max-w-[16ch]">{title}</h1>
      <div className="lead">{children}</div>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={demo} disabled={state === "busy"} className="btn btn-ink">
          {demoLabel}
        </button>
        <Link href="/auth" className="btn btn-line">
          Sign in
        </Link>
      </div>
      {state === "failed" && (
        <p role="alert" className="text-bad">
          The demo account could not be opened. Wait a moment and try again.
        </p>
      )}
    </div>
  );
}
