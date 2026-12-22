"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/observability";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientError(error, "app/global-error.tsx");
  }, [error]);

  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-card text-ink flex items-center justify-center p-6">
        <div className="max-w-md rounded-3xl border border-line bg-card p-8 text-center space-y-4">
          <div className="text-xs font-mono text-heat">
            CORSO Global Recovery
          </div>
          <h1 className="text-2xl font-semibold">Application Fault Isolated</h1>
          <p className="text-sm text-ink-2">
            {error.message || "Critical error captured cleanly."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}
