import type { AddressInfo } from "node:net";
import type { SessionInfo } from "@fleet/shared";
import { createApp, type AppOptions } from "../src/app.ts";
import type { SecurityEvent } from "../src/security-log.ts";
import { DEMO_USERS } from "../src/seed.ts";

export const ORIGIN = "http://web.test";

export async function startApp(options: Partial<AppOptions> = {}) {
  const events: { event: SecurityEvent; details: Record<string, unknown> }[] = [];
  const app = await createApp({
    databasePath: ":memory:", webOrigin: ORIGIN, secureCookie: false, seedDemoUsers: true, scryptN: 1024,
    log: (event, details) => void events.push({ event, details }),
    ...options,
  });
  await new Promise<void>((resolve) => app.http.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(app.http.address() as AddressInfo).port}`;
  if (app.fleet.size === 0) {
    app.fleet.addDrivers(
      ["d1", "d2"].map((id) => ({ id, name: id, plate: id, status: "available", version: 1, lat: 30, lng: 31 })),
    );
  }

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url + path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
      body: JSON.stringify(body),
    });

  async function signIn(role: "dispatcher" | "viewer") {
    const { email, password } = DEMO_USERS.find((u) => u.role === role)!;
    const res = await post("/auth/login", { email, password });
    const setCookie = res.headers.get("set-cookie")!;
    const cookie = setCookie.split(";")[0]!;
    const info = (await res.json()) as SessionInfo;
    const headers = { cookie, "x-csrf-token": info.csrfToken };
    const ticket = async (): Promise<string> => {
      const res = await post("/auth/socket-ticket", {}, headers);
      if (!res.ok) throw Object.assign(new Error("no ticket"), { status: res.status });
      return ((await res.json()) as { ticket: string }).ticket;
    };
    return { cookie, setCookie, info, headers, ticket };
  }

  return { ...app, url, post, signIn, events };
}
