import type { DriverStatus } from "@fleet/shared";

export const STATUS: Record<DriverStatus, { label: string; color: string; dot: string }> = {
  available: { label: "Available", color: "#0b7a53", dot: "bg-available" },
  to_pickup: { label: "To pickup", color: "#b45309", dot: "bg-pickup" },
  on_trip: { label: "On trip", color: "#2450c8", dot: "bg-trip" },
};
export const STALE_COLOR = "#7a8396";
