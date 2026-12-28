import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ORIGIN, startApp } from "../../server/test/helpers.ts";
import { FleetConnection, type ConnectionStatus } from "../src/lib/fleet-connection.ts";
import { FleetStore } from "../src/lib/fleet-store.ts";

// The real client against the real server, over a real socket.
let app: Awaited<ReturnType<typeof startApp>>;
let connection: FleetConnection;
let store: FleetStore;
let statuses: ConnectionStatus[];
let failSnapshots: boolean;
let failTickets: boolean;
let session: Awaited<ReturnType<typeof app.signIn>>;
const onSignedOut = vi.fn();
const statusOf = (id: string) => store.getView().find((d) => d.id === id)?.status;

beforeEach(async () => {
  app = await startApp();
  session = await app.signIn("dispatcher");
  store = new FleetStore();
  statuses = [];
  failSnapshots = false;
  failTickets = false;
  onSignedOut.mockReset();
  connection = new FleetConnection({
    url: app.url, store, onSignedOut, flushMs: 20, retryMs: 50,
    onStatus: (s) => statuses.push(s),
    fetchTicket: async () => {
      if (failTickets) throw new Error("network");
      return session.ticket();
    },
    fetchSnapshot: async () => {
      if (failSnapshots) throw new Error("network");
      const res = await fetch(`${app.url}/drivers`, { headers: { cookie: session.cookie } });
      if (!res.ok) throw Object.assign(new Error(), { status: res.status });
      return res.json();
    },
    socketOptions: {
      transports: ["websocket"], reconnectionDelay: 100,
      extraHeaders: { origin: ORIGIN },
    },
  });
  await vi.waitFor(() => expect(statuses.at(-1)).toBe("live"));
});
afterEach(async () => {
  connection.close();
  await app.close();
});

test("a ride change missed during a drop is recovered after reconnecting", async () => {
  for (const socket of app.io.sockets.sockets.values()) socket.conn.close();
  app.fleet.changeStatus({ id: "d1", from: "available", to: "to_pickup", actor: "test" }); // nobody is connected to hear this
  await vi.waitFor(() => expect(statuses).toEqual(["connecting", "live", "reconnecting", "live"]), 3000);
  expect(statusOf("d1")).toBe("to_pickup");
});

test("it is not live until the snapshot after a reconnect succeeds", async () => {
  failSnapshots = true;
  for (const socket of app.io.sockets.sockets.values()) socket.conn.close();
  await vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(1), 3000);
  await new Promise((r) => setTimeout(r, 120));
  expect(statuses.at(-1)).toBe("reconnecting");
  failSnapshots = false;
  await vi.waitFor(() => expect(statuses.at(-1)).toBe("live"));
});

test("when the session ends on the server, the client signs out once and stops", async () => {
  await app.post("/auth/logout", {}, session.headers);
  await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce(), 3000);
  await new Promise((r) => setTimeout(r, 200));
  expect(onSignedOut).toHaveBeenCalledOnce();
  expect(app.io.sockets.sockets.size).toBe(0);
});

test("a failed ticket request is retried and does not sign the user out", async () => {
  failTickets = true;
  for (const socket of app.io.sockets.sockets.values()) socket.conn.close();
  await vi.waitFor(() => expect(statuses.at(-1)).toBe("reconnecting"));
  await new Promise((r) => setTimeout(r, 400));
  expect(onSignedOut).not.toHaveBeenCalled();
  failTickets = false;
  await vi.waitFor(() => expect(statuses.at(-1)).toBe("live"), 3000);
});
