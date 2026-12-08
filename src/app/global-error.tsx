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
      <body className="min-h-screen bg-[#08090c] text-[#f5f1e8] flex items-center justify-center p-6">
        <div className="max-w-md rounded-3xl border border-white/15 bg-[#0e1118] p-8 text-center space-y-4">
          <div className="text-xs font-mono uppercase tracking-widest text-[#ff6b2c]">
            CORSO Global Recovery
          </div>
          <h1 className="text-2xl font-semibold">Application Fault Isolated</h1>
          <p className="text-sm text-[#b7b3a8]">
            {error.message || "Critical error captured cleanly."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-[#ff6b2c] px-5 py-2.5 text-sm font-semibold text-[#08090c] cursor-pointer"
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}
