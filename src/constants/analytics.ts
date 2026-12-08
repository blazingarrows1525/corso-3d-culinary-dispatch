export const ANALYTICS_EVENTS = {
  PAGE_VIEW: "page_view",
  WEB_VITAL_REPORTED: "web_vital_reported",
  DISH_3D_INSPECT: "dish_3d_inspect",
  DISH_XRAY_TOGGLE: "dish_xray_toggle",
  CART_ADD: "cart_add",
  CHECKOUT_COMPLETE: "checkout_complete",
  ORDER_TELEMETRY_SCRUB: "order_telemetry_scrub",
  ML_GATE_STRESS_TEST: "ml_gate_stress_test",
  AI_TO_HUMAN_ESCALATE: "ai_to_human_escalate",
  CLIENT_ERROR: "client_error",
} as const;

export type AnalyticsEventName =
  (typeof ANALYTICS_EVENTS)[keyof typeof ANALYTICS_EVENTS];

export type AnalyticsEventProps = Record<
  string,
  string | number | boolean | null | undefined
>;

export const CONSENT_STORAGE_KEY = "corso_telemetry_consent";
