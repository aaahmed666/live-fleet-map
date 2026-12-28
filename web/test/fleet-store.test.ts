import type { DriverSnapshot } from "@fleet/shared";
import { beforeEach, expect, test, vi } from "vitest";
import { filterDrivers, FleetStore } from "../src/lib/fleet-store.ts";

const driver = (over: Partial<DriverSnapshot> = {}): DriverSnapshot => ({
  id: "d1", name: "Mona Fathy", plate: "CAI 1001", status: "available",
  lat: 30, lng: 31, heading: 0, speedKmh: 20, seq: 5, version: 5, ageMs: 0, ...over,
});
const fix = (seq: number, lat: number) => ({ id: "d1", seq, lat, lng: 31, heading: 0, speedKmh: 20 });

let clock = 0;
let store: FleetStore;
const only = () => store.getView()[0]!;
beforeEach(() => {
  clock = 1_000_000;
  store = new FleetStore(() => clock);
  store.applySnapshot([driver()]);
});

test("many fixes cause one update, and the newest wins", () => {
  const listener = vi.fn();
  store.subscribe(listener);
  for (let seq = 6; seq <= 50; seq++) store.queuePosition(fix(seq, 30 + seq / 1000));
  store.queuePosition(fix(20, 99));
  expect(listener).not.toHaveBeenCalled();
  store.flush();
  expect(listener).toHaveBeenCalledOnce();
  expect(only()).toMatchObject({ seq: 50, lat: 30.05 });
});

test("a ride change is applied at once, without waiting for the flush", () => {
  store.applyStatus({ id: "d1", status: "to_pickup", version: 6 });
  expect(only().status).toBe("to_pickup");
});

test("repeated and out-of-order ride changes are ignored", () => {
  store.applyStatus({ id: "d1", status: "on_trip", version: 7 });
  store.applyStatus({ id: "d1", status: "to_pickup", version: 6 });
  expect(only()).toMatchObject({ status: "on_trip", version: 7 });
});

test("an older snapshot does not undo newer live events", () => {
  store.applyStatus({ id: "d1", status: "to_pickup", version: 6 });
  store.queuePosition(fix(9, 30.5));
  store.flush();
  store.applySnapshot([driver()]);
  expect(only()).toMatchObject({ status: "to_pickup", version: 6, seq: 9, lat: 30.5 });
});

test("a newer snapshot repairs missed events and removes drivers who left", () => {
  store.applySnapshot([driver(), driver({ id: "d2" })]);
  store.applySnapshot([driver({ status: "on_trip", version: 8, seq: 30, lat: 30.9 })]);
  expect(store.getView()).toHaveLength(1);
  expect(only()).toMatchObject({ status: "on_trip", seq: 30, lat: 30.9 });
});

test("a silent driver becomes stale, and recovers with the next fix", () => {
  clock += 10_001;
  store.flush();
  expect(only().stale).toBe(true);
  store.queuePosition(fix(6, 30));
  store.flush();
  expect(only().stale).toBe(false);
});

test("a driver already silent when the page opens is stale from the start", () => {
  store.applySnapshot([driver({ id: "d3", ageMs: 15_000 })]);
  expect(only().stale).toBe(true);
});

test("the view keeps its identity when a flush changes nothing", () => {
  const before = store.getView();
  store.flush();
  expect(store.getView()).toBe(before);
});

test("search matches name or plate, combined with status", () => {
  store.applySnapshot([driver(), driver({ id: "d2", name: "Omar Saad", plate: "CAI 1002", status: "on_trip" })]);
  const ids = (...args: [string, "all" | "available"]) => filterDrivers(store.getView(), ...args).map((d) => d.id);
  expect(ids("mona", "all")).toEqual(["d1"]);
  expect(ids("1002", "all")).toEqual(["d2"]);
  expect(ids("cai", "available")).toEqual(["d1"]);
});
