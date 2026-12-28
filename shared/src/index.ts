export const DRIVER_STATUSES = ["available", "to_pickup", "on_trip"] as const;
export type DriverStatus = (typeof DRIVER_STATUSES)[number];

export interface Position {
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
}

/** One GPS fix. `seq` grows by one per driver, so late or repeated fixes can be dropped. */
export interface PositionEvent extends Position {
  id: string;
  seq: number;
}

/** A ride change. `version` grows by one per driver and also guards against stale commands. */
export interface StatusEvent {
  id: string;
  status: DriverStatus;
  version: number;
}

export interface DriverSnapshot extends PositionEvent, StatusEvent {
  name: string;
  plate: string;
  /** Time since the last fix. An age, not a timestamp, so client clocks do not matter. */
  ageMs: number;
}

export type Role = "dispatcher" | "viewer";
export type Permission = "ride:assign" | "ride:cancel";

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  dispatcher: ["ride:assign", "ride:cancel"],
  viewer: [],
};

export interface SessionInfo {
  user: { email: string; name: string; role: Role };
  permissions: readonly Permission[];
  csrfToken: string;
}

export interface ServerToClientEvents {
  "driver:position": (event: PositionEvent) => void;
  "driver:status": (event: StatusEvent) => void;
}

/** The socket is read-only. Commands go over HTTP, where CSRF and permissions are checked. */
export type ClientToServerEvents = Record<string, never>;

export const UNAUTHENTICATED = "unauthenticated";
export const CSRF_HEADER = "x-csrf-token";
export const SESSION_COOKIE = "fleet_session";
