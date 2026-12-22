"use client";

import {
  ANALYTICS_EVENTS,
  CONSENT_STORAGE_KEY,
  type AnalyticsEventName,
  type AnalyticsEventProps,
} from "@/constants/analytics";

export function isTelemetryAllowed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const val = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    return val !== "denied";
  } catch {
    return true;
  }
}

export function track(
  event: AnalyticsEventName,
  properties: AnalyticsEventProps = {}
): void {
  if (typeof window === "undefined" || !isTelemetryAllowed()) return;

  const payload = JSON.stringify({
    event,
    path: window.location.pathname,
    timestamp: new Date().toISOString(),
    properties,
  });

  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon("/api/telemetry/frontend", blob)) {
        return;
      }
    }
    void fetch("/api/telemetry/frontend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-blocking best-effort fan-out; never disrupt UI flows
  }
}

export function reportClientError(error: unknown, source = "boundary"): void {
  const message = error instanceof Error ? error.message : String(error);
  track(ANALYTICS_EVENTS.CLIENT_ERROR, {
    source,
    message: message.slice(0, 240),
  });
}

/** Measures paint and layout stability, and reports each once, when the visitor leaves or hides the page. */
export function observeWebVitals(): () => void {
  if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return () => {};
  }

  const observers: PerformanceObserver[] = [];
  let lcpMs: number | null = null;
  let cls: number | null = null;

  const observe = (type: string, onEntry: (entry: PerformanceEntry) => void) => {
    try {
      const observer = new PerformanceObserver((list) => list.getEntries().forEach(onEntry));
      observer.observe({ type, buffered: true });
      observers.push(observer);
      return true;
    } catch {
      return false; // this browser doesn't measure it
    }
  };
  observe("largest-contentful-paint", (entry) => {
    lcpMs = Math.round(entry.startTime);
  });
  if (
    observe("layout-shift", (entry) => {
      const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!shift.hadRecentInput) cls = (cls ?? 0) + shift.value;
    })
  ) {
    cls = 0;
  }

  const stop = () => {
    observers.forEach((o) => o.disconnect());
    document.removeEventListener("visibilitychange", report);
  };
  function report() {
    if (document.visibilityState !== "hidden") return;
    stop();
    if (lcpMs !== null) track(ANALYTICS_EVENTS.WEB_VITAL_REPORTED, { metric: "LCP", valueMs: lcpMs });
    if (cls !== null) track(ANALYTICS_EVENTS.WEB_VITAL_REPORTED, { metric: "CLS", value: Number(cls.toFixed(4)) });
  }
  document.addEventListener("visibilitychange", report);
  return stop;
}
