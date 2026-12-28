import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEMO_USERS } from "../src/seed.ts";
import { DEFAULT_SCRYPT_N } from "../src/services/auth-service.ts";
import { startApp } from "./helpers.ts";

let app: Awaited<ReturnType<typeof startApp>>;
beforeEach(async () => void (app = await startApp()));
afterEach(() => app.close());

test("the session cookie is HttpOnly and SameSite, and its value is never in the body", async () => {
  const { setCookie, cookie, info } = await app.signIn("dispatcher");
  expect(setCookie).toMatch(/HttpOnly/);
  expect(setCookie).toMatch(/SameSite=Lax/);
  expect(JSON.stringify(info)).not.toContain(cookie.split("=")[1]);
});

test("the cookie is Secure when configured for HTTPS", async () => {
  const secure = await startApp({ secureCookie: true });
  expect((await secure.signIn("viewer")).setCookie).toMatch(/Secure/);
  await secure.close();
});

test("driver data needs a session", async () => {
  expect((await fetch(`${app.url}/drivers`)).status).toBe(401);
  const { cookie } = await app.signIn("viewer");
  expect((await fetch(`${app.url}/drivers`, { headers: { cookie } })).status).toBe(200);
});

test("an expired session is refused", async () => {
  const short = await startApp({ sessionTtlMs: 50 });
  const { cookie } = await short.signIn("viewer");
  await new Promise((r) => setTimeout(r, 80));
  expect((await fetch(`${short.url}/auth/me`, { headers: { cookie } })).status).toBe(401);
  await short.close();
});

test("a command without the right CSRF token changes nothing", async () => {
  const { cookie } = await app.signIn("dispatcher");
  const other = await app.signIn("dispatcher");
  const attempts: Record<string, string>[] = [{ cookie }, { cookie, "x-csrf-token": other.info.csrfToken }];
  for (const headers of attempts) {
    const res = await app.post("/drivers/d1/assign", { expectedVersion: 1 }, headers);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "bad_csrf_token" });
  }
  expect(app.fleet.get("d1")!.status).toBe("available");
});

test("requests from another origin are refused, including sign-in", async () => {
  const { headers } = await app.signIn("dispatcher");
  const origin = "http://evil.test";
  expect((await app.post("/drivers/d1/assign", { expectedVersion: 1 }, { ...headers, origin })).status).toBe(403);
  expect((await app.post("/auth/login", {}, { origin })).status).toBe(403);
});

test("a viewer cannot assign a ride even with a valid session and CSRF token", async () => {
  const { headers } = await app.signIn("viewer");
  const res = await app.post("/drivers/d1/assign", { expectedVersion: 1 }, headers);
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ error: "forbidden" });
});

test("when two dispatchers assign the same driver, only one succeeds", async () => {
  const a = await app.signIn("dispatcher");
  const b = await app.signIn("dispatcher");
  const results = await Promise.all(
    [a, b].map(({ headers }) => app.post("/drivers/d1/assign", { expectedVersion: 1 }, headers)),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
});

test("a cancel based on an outdated version is refused", async () => {
  const { headers } = await app.signIn("dispatcher");
  await app.post("/drivers/d1/assign", { expectedVersion: 1 }, headers);
  expect((await app.post("/drivers/d1/cancel", { expectedVersion: 1 }, headers)).status).toBe(409);
  expect((await app.post("/drivers/d1/cancel", { expectedVersion: 2 }, headers)).status).toBe(200);
});

test("signing out ends the session on the server", async () => {
  const { headers, cookie } = await app.signIn("viewer");
  expect((await app.post("/auth/logout", {}, headers)).status).toBe(204);
  expect((await fetch(`${app.url}/auth/me`, { headers: { cookie } })).status).toBe(401);
});

test("repeated failed sign-ins are blocked, even with the right password afterwards", async () => {
  const { email, password } = DEMO_USERS[0]!;
  for (let i = 0; i < 10; i++) {
    expect((await app.post("/auth/login", { email, password: "wrong" })).status).toBe(401);
  }
  expect((await app.post("/auth/login", { email, password })).status).toBe(429);
});

test("malformed JSON gets a 400, not a stack trace", async () => {
  const res = await fetch(`${app.url}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://web.test" },
    body: "{",
  });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "invalid_request" });
});

test("parallel guesses cannot slip past the sign-in limit", async () => {
  const { email } = DEMO_USERS[0]!;
  const results = await Promise.all(
    Array.from({ length: 14 }, () => app.post("/auth/login", { email, password: "wrong" })),
  );
  expect(results.filter((r) => r.status === 429)).toHaveLength(4);
});

test("sessions and ride status survive a restart", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "fleet-"));
  const databasePath = path.join(dir, "fleet.db");
  const first = await startApp({ databasePath });
  const { cookie, headers } = await first.signIn("dispatcher");
  await first.post("/drivers/d1/assign", { expectedVersion: 1 }, headers);
  await first.close();

  const second = await startApp({ databasePath });
  const res = await fetch(`${second.url}/drivers`, { headers: { cookie } });
  expect(await res.json()).toContainEqual(expect.objectContaining({ id: "d1", status: "to_pickup", version: 2 }));
  await second.close();
  await rm(dir, { recursive: true });
});

test("the database stores neither the password nor the cookie value", async () => {
  const { cookie } = await app.signIn("viewer");
  const rows = JSON.stringify([
    app.db.prepare("SELECT * FROM sessions").all(),
    app.db.prepare("SELECT email, hex(salt) AS salt, hex(password_hash) AS hash FROM users").all(),
  ]);
  expect(rows).not.toContain(cookie.split("=")[1]);
  for (const { password } of DEMO_USERS) expect(rows).not.toContain(password);
});

test("a ride change is audited with who made it, and a refused one is not", async () => {
  const { headers, info } = await app.signIn("dispatcher");
  await app.post("/drivers/d1/assign", { expectedVersion: 1 }, headers);
  await app.post("/drivers/d1/assign", { expectedVersion: 1 }, headers);
  const audit = app.db.prepare("SELECT actor, driver_id, from_status, to_status, version FROM ride_audit").all();
  expect(audit.map((row) => ({ ...row }))).toEqual([
    { actor: info.user.email, driver_id: "d1", from_status: "available", to_status: "to_pickup", version: 2 },
  ]);
});

test("refusals are logged without secrets", async () => {
  const { email } = DEMO_USERS[0]!;
  await app.post("/auth/login", { email, password: "my-secret-guess" });
  const viewer = await app.signIn("viewer");
  await app.post("/drivers/d1/assign", { expectedVersion: 1 }, viewer.headers);
  await app.post("/drivers/d1/assign", { expectedVersion: 1 }, { cookie: viewer.cookie });
  expect(app.events.map((e) => e.event)).toEqual(["login_failed", "login_succeeded", "permission_denied", "csrf_rejected"]);
  const text = JSON.stringify(app.events);
  for (const secret of ["my-secret-guess", viewer.cookie.split("=")[1]!, viewer.info.csrfToken]) {
    expect(text).not.toContain(secret);
  }
});

test("SQL in the input is treated as text", async () => {
  const { headers } = await app.signIn("dispatcher");
  const id = encodeURIComponent("d1' OR '1'='1");
  expect((await app.post(`/drivers/${id}/assign`, { expectedVersion: 1 }, headers)).status).toBe(404);
  expect((await app.post("/auth/login", { email: "' OR 1=1 --", password: "x" })).status).toBe(401);
});

test("an unexpected failure returns a plain 500", async () => {
  const { cookie } = await app.signIn("viewer");
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  app.fleet.snapshot = () => { throw new Error("secret detail"); };
  const res = await fetch(`${app.url}/drivers`, { headers: { cookie } });
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: "internal_error" });
  expect(consoleError).toHaveBeenCalledOnce();
  consoleError.mockRestore();
});

test("the default password hash cost works and is OWASP's recommendation", async () => {
  expect(DEFAULT_SCRYPT_N).toBe(131_072);
  const strong = await startApp({ scryptN: undefined });
  expect((await strong.signIn("viewer")).info.user.role).toBe("viewer");
  await strong.close();
}, 20_000);
