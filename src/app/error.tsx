"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@/lib/observability";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientError(error, "app/error.tsx");
  }, [error]);

  return (
    <div className="mx-auto max-w-xl px-6 py-20 text-center space-y-5">
      <div className="font-mono-tech text-xs uppercase tracking-[0.2em] text-[#ff6b2c]">
        Telemetry Recovery Boundary
      </div>
      <h1 className="font-display text-3xl font-semibold text-[#f5f1e8]">
        Something interrupted this view
      </h1>
      <p className="text-sm text-[#b7b3a8]">
        {error.message || "Unexpected rendering fault captured by CORSO observability."}
      </p>
      <div className="flex justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-[#ff6b2c] px-5 py-2.5 text-sm font-semibold text-[#08090c] hover:bg-[#ff7f47] cursor-pointer"
        >
          Retry View
        </button>
        <Link
          href="/"
          className="rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-medium text-[#f5f1e8] hover:bg-white/10"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
