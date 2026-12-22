"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@/lib/observability";

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error, "app/error.tsx");
  }, [error]);

  return (
    <div className="wrap space-y-6 py-20 lg:py-28">
      <h1 className="title-lg">This page didn&rsquo;t load</h1>
      <p className="lead">It is us, not you, and we have been told. Trying again often works.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="btn btn-ink">
          Try again
        </button>
        <Link href="/" className="btn btn-line">
          Go home
        </Link>
      </div>
    </div>
  );
}
