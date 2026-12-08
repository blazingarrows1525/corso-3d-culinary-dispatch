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

export function observeWebVitals(): () => void {
  if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return () => {};
  }

  const observers: PerformanceObserver[] = [];

  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        track(ANALYTICS_EVENTS.WEB_VITAL_REPORTED, {
          metric: "LCP",
          valueMs: Math.round(last.startTime),
        });
      }
    });
    lcpObs.observe({ type: "largest-contentful-paint", buffered: true });
    observers.push(lcpObs);
  } catch {
    // Unsupported metric entry type
  }

  try {
    let clsValue = 0;
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value?: number;
          hadRecentInput?: boolean;
        };
        if (!shift.hadRecentInput && typeof shift.value === "number") {
          clsValue += shift.value;
        }
      }
      track(ANALYTICS_EVENTS.WEB_VITAL_REPORTED, {
        metric: "CLS",
        value: Number(clsValue.toFixed(4)),
      });
    });
    clsObs.observe({ type: "layout-shift", buffered: true });
    observers.push(clsObs);
  } catch {
    // Unsupported metric entry type
  }

  return () => {
    observers.forEach((o) => {
      try {
        o.disconnect();
      } catch {
        // ignore
      }
    });
  };
}
