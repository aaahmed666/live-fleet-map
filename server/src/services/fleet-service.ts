import type { DriverSnapshot, Position, PositionEvent, StatusEvent } from "@fleet/shared";
import type { DriverRecord, DriverRepository, StatusChange } from "../data/driver-repository.ts";

type LiveDriver = Omit<DriverSnapshot, "ageMs"> & { lastFixAt: number };

export type StatusChangeResult =
  | { ok: true; event: StatusEvent }
  | { ok: false; reason: "not_found" | "conflict" };

/**
 * Fleet rules. Ride status is stored in the database. GPS fixes arrive hundreds of times a second
 * and are replaced a second later, so they stay in memory.
 */
export class FleetService {
  private readonly repository: DriverRepository;
  private readonly live = new Map<string, LiveDriver>();
  onPosition: (event: PositionEvent) => void = () => {};
  onStatus: (event: StatusEvent) => void = () => {};

  constructor(repository: DriverRepository) {
    this.repository = repository;
    for (const driver of repository.all()) this.track(driver);
  }

  get size(): number {
    return this.live.size;
  }

  addDrivers(drivers: DriverRecord[]): void {
    this.repository.insertMany(drivers);
    drivers.forEach((d) => this.track(d));
  }

  get(id: string): Readonly<LiveDriver> | undefined {
    return this.live.get(id);
  }

  ids(): string[] {
    return [...this.live.keys()];
  }

  snapshot(): DriverSnapshot[] {
    const now = Date.now();
    return [...this.live.values()].map(({ lastFixAt, ...driver }) => ({ ...driver, ageMs: now - lastFixAt }));
  }

  move(id: string, position: Position): void {
    const driver = this.live.get(id);
    if (!driver) return;
    // Clock-based, so numbers keep growing after a restart and open dashboards accept new fixes.
    const seq = Math.max(driver.seq + 1, Date.now());
    Object.assign(driver, position, { seq, lastFixAt: Date.now() });
    this.onPosition({ id, seq, ...position });
  }

  changeStatus(change: StatusChange): StatusChangeResult {
    const driver = this.live.get(change.id);
    if (!driver) return { ok: false, reason: "not_found" };
    const version = this.repository.changeStatus(change);
    if (version === null) return { ok: false, reason: "conflict" };
    driver.status = change.to;
    driver.version = version;
    const event = { id: change.id, status: change.to, version };
    this.onStatus(event);
    return { ok: true, event };
  }

  private track(driver: DriverRecord): void {
    const now = Date.now();
    this.live.set(driver.id, { ...driver, heading: 0, speedKmh: 0, seq: now, lastFixAt: now });
  }
}
