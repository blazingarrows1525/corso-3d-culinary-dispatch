import type { OrderStatus } from "@/lib/types";

export const PIPELINE: OrderStatus[] = [
  "PLACED",
  "CONFIRMED",
  "PREPARING",
  "QUALITY_SEALED",
  "PICKED_UP",
  "IN_TRANSIT",
  "ARRIVING",
  "DELIVERED",
];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PLACED: "Placed",
  CONFIRMED: "Accepted",
  PREPARING: "Cooking",
  QUALITY_SEALED: "Sealed",
  PICKED_UP: "Picked up",
  IN_TRANSIT: "On the way",
  ARRIVING: "Arriving",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export const isActive = (s: OrderStatus) => s !== "DELIVERED" && s !== "CANCELLED";

/** Pickup happens at about half of `progressPct`; the rest is the ride itself. */
export function rideShare(progressPct: number): number {
  return Math.min(1, Math.max(0, (progressPct - 50) / 48));
}
export const progressAtRide = (t: number) => 50 + t * 48;
