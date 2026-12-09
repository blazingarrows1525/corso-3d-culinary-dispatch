"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { ANALYTICS_EVENTS } from "@/constants/analytics";
import { observeWebVitals, reportClientError, track } from "@/lib/observability";

export function ObservabilityProvider() {
  const pathname = usePathname();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      track(ANALYTICS_EVENTS.PAGE_VIEW, { pathname });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    let cleanupVitals: () => void = () => {};
    const timer = window.setTimeout(() => {
      cleanupVitals = observeWebVitals();
    }, 1500);
    const onError = (event: ErrorEvent) => {
      reportClientError(event.error || event.message, "window.error");
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      reportClientError(event.reason, "unhandledrejection");
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.clearTimeout(timer);
      cleanupVitals();
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
