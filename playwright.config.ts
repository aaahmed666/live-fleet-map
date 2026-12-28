import { defineConfig } from "@playwright/test";

const server = { reuseExistingServer: !process.env.CI, timeout: 120_000 };

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL: "http://localhost:3210", trace: "retain-on-failure" },
  // Tests run against the production build: `npm run build` first.
  webServer: [
    { ...server, command: "npm start -w server", env: { DATABASE_PATH: ":memory:", RANDOM_EVENTS: "false" }, url: "http://localhost:4210/health" },
    { ...server, command: "npm start -w web", url: "http://localhost:3210/login" },
  ],
});
