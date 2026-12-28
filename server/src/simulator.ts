import { DRIVER_STATUSES, type DriverStatus } from "@fleet/shared";
import type { FleetService } from "./services/fleet-service.ts";

const CAIRO = { south: 29.95, north: 30.16, west: 31.13, east: 31.5 };
const FIRST = ["Omar", "Mona", "Karim", "Salma", "Youssef", "Nour", "Tarek", "Hana", "Sherif", "Dina", "Adel", "Laila"];
const LAST = ["Hassan", "Fathy", "Saad", "Mansour", "Ibrahim", "Kamal", "Nabil", "Farouk", "Zaki", "Refaat"];

const between = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;

export function addDemoDrivers(fleet: FleetService, count: number): void {
  fleet.addDrivers(
    Array.from({ length: count }, (_, i) => ({
      id: `d${i + 1}`,
      name: `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}`,
      plate: `CAI ${1001 + i}`,
      status: pick(DRIVER_STATUSES),
      version: 1,
      lat: between(CAIRO.south, CAIRO.north),
      lng: between(CAIRO.west, CAIRO.east),
    })),
  );
}

/** Each driver reports on its own one-second timer, as real devices do. Movement ignores roads. */
export function startSimulator(fleet: FleetService, randomEvents: boolean): () => void {
  const timers: NodeJS.Timeout[] = [];
  const silentUntil = new Map<string, number>();
  const headings = new Map(fleet.ids().map((id) => [id, between(0, 360)]));

  for (const id of fleet.ids()) {
    timers.push(
      setTimeout(() => {
        timers.push(setInterval(() => step(id), 1000));
      }, between(0, 1000)),
    );
  }

  function step(id: string) {
    const driver = fleet.get(id);
    if (!driver) return;

    // Rides move forward on their own; only a dispatcher takes a driver out of "available".
    const next: Partial<Record<DriverStatus, DriverStatus>> = { to_pickup: "on_trip", on_trip: "available" };
    const to = next[driver.status];
    if (randomEvents && to && Math.random() < 0.01) fleet.changeStatus({ id, from: driver.status, to, actor: "simulator" });

    // Now and then a device loses signal for 20 to 40 seconds.
    if ((silentUntil.get(id) ?? 0) > Date.now()) return;
    if (randomEvents && Math.random() < 0.001) {
      silentUntil.set(id, Date.now() + between(20_000, 40_000));
      return;
    }

    const speedKmh = Math.min(70, Math.max(10, driver.speedKmh + between(-4, 4)));
    let heading = (headings.get(id)! + between(-12, 12) + 360) % 360;
    const metres = speedKmh / 3.6;
    const rad = (heading * Math.PI) / 180;
    let lat = driver.lat + (metres * Math.cos(rad)) / 111_320;
    let lng = driver.lng + (metres * Math.sin(rad)) / (111_320 * Math.cos((driver.lat * Math.PI) / 180));
    if (lat < CAIRO.south || lat > CAIRO.north || lng < CAIRO.west || lng > CAIRO.east) {
      heading = (heading + 180) % 360;
      lat = driver.lat;
      lng = driver.lng;
    }
    headings.set(id, heading);
    fleet.move(id, { lat, lng, heading, speedKmh });
  }

  return () => timers.forEach(clearTimeout);
}
