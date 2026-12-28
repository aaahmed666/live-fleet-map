import { expect, test } from "vitest";
import { loadConfig } from "../src/config.ts";

const production = { NODE_ENV: "production", WEB_ORIGIN: "https://fleet.example", COOKIE_SECURE: "true" };

test("development works without any settings", () => {
  expect(loadConfig({})).toMatchObject({ port: 4210, webOrigin: "http://localhost:3210", seedDemoUsers: true });
});

test("production refuses plain http and insecure cookies", () => {
  expect(() => loadConfig({ ...production, WEB_ORIGIN: "http://fleet.example" })).toThrow(/https/);
  expect(() => loadConfig({ ...production, COOKIE_SECURE: "false" })).toThrow(/COOKIE_SECURE/);
});

test("production has no demo accounts unless they are allowed on purpose", () => {
  expect(loadConfig(production).seedDemoUsers).toBe(false);
  expect(loadConfig({ ...production, ALLOW_DEMO_USERS: "true" }).seedDemoUsers).toBe(true);
});
