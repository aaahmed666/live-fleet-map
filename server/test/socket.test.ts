import { UNAUTHENTICATED } from "@fleet/shared";
import { io, type Socket } from "socket.io-client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ORIGIN, startApp } from "./helpers.ts";

let app: Awaited<ReturnType<typeof startApp>>;
let sockets: Socket[] = [];
beforeEach(async () => void (app = await startApp()));
afterEach(async () => {
  sockets.forEach((s) => s.disconnect());
  sockets = [];
  await app.close();
});

function connect(headers: Record<string, string>, url = app.url) {
  const socket = io(url, {
    forceNew: true, transports: ["websocket"], reconnection: false, extraHeaders: { origin: ORIGIN, ...headers },
  });
  sockets.push(socket);
  return socket;
}
const once = <T>(socket: Socket, event: string) => new Promise<T>((resolve) => socket.once(event, resolve));

test("a socket without a session is refused", async () => {
  expect((await once<Error>(connect({}), "connect_error")).message).toBe(UNAUTHENTICATED);
});

test("a socket from another origin is refused even with a valid cookie", async () => {
  const { cookie } = await app.signIn("viewer");
  const error = await once<Error>(connect({ cookie, origin: "http://evil.test" }), "connect_error");
  expect(error.message).not.toBe(UNAUTHENTICATED);
});

test("a signed-in socket receives ride changes and GPS fixes", async () => {
  const { cookie } = await app.signIn("viewer");
  const socket = connect({ cookie });
  await once(socket, "connect");
  const status = once(socket, "driver:status");
  const position = once(socket, "driver:position");
  app.fleet.changeStatus({ id: "d1", from: "available", to: "to_pickup", actor: "test" });
  app.fleet.move("d2", { lat: 30.1, lng: 31.1, heading: 90, speedKmh: 40 });
  expect(await status).toEqual({ id: "d1", status: "to_pickup", version: 2 });
  expect(await position).toMatchObject({ id: "d2", lat: 30.1 });
});

test("signing out closes that session's socket and leaves others open", async () => {
  const [a, b] = [await app.signIn("viewer"), await app.signIn("viewer")];
  const [first, second] = [connect({ cookie: a.cookie }), connect({ cookie: b.cookie })];
  await Promise.all([once(first, "connect"), once(second, "connect")]);
  const closed = once(first, "disconnect");
  await app.post("/auth/logout", {}, a.headers);
  await closed;
  expect(second.connected).toBe(true);
});

test("an open socket is closed when its session expires", async () => {
  const short = await startApp({ sessionTtlMs: 200 });
  const { cookie } = await short.signIn("viewer");
  const socket = connect({ cookie }, short.url);
  await once(socket, "connect");
  await once(socket, "disconnect");
  await short.close();
});
