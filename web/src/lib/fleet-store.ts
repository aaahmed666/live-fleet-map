import type { DriverSnapshot, DriverStatus, PositionEvent, StatusEvent } from "@fleet/shared";

export const STALE_AFTER_MS = 10_000;

export interface Driver extends Omit<DriverSnapshot, "ageMs"> {
  lastFixAt: number;
  stale: boolean;
}

/**
 * Live fleet state, kept outside React.
 *
 * GPS fixes wait in a buffer and are applied together by `flush`, so 300 fixes per second cost one
 * update. Ride changes skip the buffer. `seq` and `version` make every merge safe in any order:
 * a snapshot can arrive before, between or after live events and never moves a driver backwards.
 */
export class FleetStore {
  private readonly drivers = new Map<string, Driver>();
  private readonly pending = new Map<string, PositionEvent & { receivedAt: number }>();
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private view: readonly Driver[] = [];

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** The same array until something changes, as useSyncExternalStore requires. */
  getView = (): readonly Driver[] => this.view;

  applySnapshot(snapshot: DriverSnapshot[]): void {
    const present = new Set(snapshot.map((d) => d.id));
    for (const id of this.drivers.keys()) if (!present.has(id)) this.drivers.delete(id);

    for (const { ageMs, ...incoming } of snapshot) {
      const lastFixAt = this.now() - ageMs;
      const current = this.drivers.get(incoming.id);
      const merged: Driver = { ...incoming, lastFixAt, stale: ageMs > STALE_AFTER_MS };
      if (current && current.seq > incoming.seq) {
        const { lat, lng, heading, speedKmh, seq, stale } = current;
        Object.assign(merged, { lat, lng, heading, speedKmh, seq, stale, lastFixAt: current.lastFixAt });
      }
      if (current && current.version > incoming.version) {
        merged.status = current.status;
        merged.version = current.version;
      }
      this.drivers.set(incoming.id, merged);
    }
    this.publish();
  }

  queuePosition(event: PositionEvent): void {
    const queued = this.pending.get(event.id);
    if (!queued || event.seq > queued.seq) this.pending.set(event.id, { ...event, receivedAt: this.now() });
  }

  applyStatus({ id, status, version }: StatusEvent): void {
    const driver = this.drivers.get(id);
    if (!driver || version <= driver.version) return;
    this.drivers.set(id, { ...driver, status, version });
    this.publish();
  }

  /** Applies buffered fixes and refreshes stale flags. Call on a timer. */
  flush(): void {
    let changed = false;
    for (const { receivedAt, ...event } of this.pending.values()) {
      const driver = this.drivers.get(event.id);
      if (!driver || event.seq <= driver.seq) continue;
      this.drivers.set(event.id, { ...driver, ...event, lastFixAt: receivedAt });
      changed = true;
    }
    this.pending.clear();
    for (const [id, driver] of this.drivers) {
      const stale = this.now() - driver.lastFixAt > STALE_AFTER_MS;
      if (stale === driver.stale) continue;
      this.drivers.set(id, { ...driver, stale });
      changed = true;
    }
    if (changed) this.publish();
  }

  private publish(): void {
    this.view = [...this.drivers.values()];
    for (const listener of this.listeners) listener();
  }
}

export function filterDrivers(drivers: readonly Driver[], search: string, status: DriverStatus | "all"): Driver[] {
  const term = search.trim().toLowerCase();
  return drivers.filter(
    (d) =>
      (status === "all" || d.status === status) &&
      (!term || d.name.toLowerCase().includes(term) || d.plate.toLowerCase().includes(term)),
  );
}
