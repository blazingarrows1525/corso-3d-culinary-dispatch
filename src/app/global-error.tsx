"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/observability";
import "./globals.css";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error, "app/global-error.tsx");
  }, [error]);

  return (
    <html lang="en">
      <body>
        <main className="wrap space-y-6 py-28">
          <h1 className="title-lg">CORSO didn&rsquo;t load</h1>
          <p className="lead">It is us, not you, and we have been told. Trying again often works.</p>
          <button type="button" onClick={reset} className="btn btn-ink">
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
