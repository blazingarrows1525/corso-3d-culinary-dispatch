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
      <div className="font-mono-tech text-xs text-heat">
        Telemetry Recovery Boundary
      </div>
      <h1 className="font-display text-3xl font-semibold text-ink">
        Something interrupted this view
      </h1>
      <p className="text-sm text-ink-2">
        {error.message || "Unexpected rendering fault captured by CORSO observability."}
      </p>
      <div className="flex justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#2b3438] cursor-pointer"
        >
          Retry View
        </button>
        <Link
          href="/"
          className="rounded-xl border border-line bg-ink/[0.04] px-5 py-2.5 text-sm font-medium text-ink hover:bg-ink/10"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
