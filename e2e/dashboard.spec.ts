import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { DEMO_USERS } from "../server/src/seed.ts";

const API = "http://localhost:3210/api";

/** An empty base map: drivers still render, without heavy tiles or a call to an outside service. */
async function stubBaseMap(page: Page) {
  const tiles = "https://tiles.openfreemap.org";
  await page.route(`${tiles}/**`, (route) => route.fulfill({ contentType: "application/x-protobuf", body: "" }));
  await page.route(`${tiles}/styles/positron`, (route) =>
    route.fulfill({ json: { version: 8, glyphs: `${tiles}/fonts/{fontstack}/{range}.pbf`, sources: {}, layers: [] } }),
  );
}

async function signIn(page: Page, role: "dispatcher" | "viewer", { realMap = false } = {}) {
  if (!realMap) await stubBaseMap(page);
  const user = DEMO_USERS.find((u) => u.role === role)!;
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Live" })).toBeVisible();
}

/**
 * Cuts and restores this page's connection to the API. Playwright's own offline mode leaves open
 * WebSockets running, and Socket.IO ignores the browser's offline event on localhost.
 */
async function controlNetwork(page: Page) {
  let offline = false;
  const open: WebSocketRoute[] = [];
  await page.route(`${API}/**`, (route) => (offline ? route.abort() : route.continue()));
  await page.routeWebSocket(/socket\.io/, async (socket) => {
    if (offline) return socket.close();
    socket.connectToServer();
    open.push(socket);
  });
  return {
    disconnect: async () => {
      offline = true;
      await Promise.all(open.splice(0).map((socket) => socket.close()));
    },
    reconnect: () => {
      offline = false;
    },
  };
}

const drivers = (page: Page) => page.getByRole("complementary", { name: "Drivers" });
const panel = (page: Page) => page.getByRole("region", { name: "Selected driver" });

async function openAvailableDriver(page: Page) {
  await drivers(page).getByRole("button", { name: "Available", exact: true }).click();
  await drivers(page).getByRole("listitem").filter({ hasText: "Available" }).first().getByRole("button").click();
  await expect(panel(page)).toBeVisible();
}

test("a visitor without a session is sent to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/login");
});

test("a wrong password shows an error and stays on the page", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("nobody@demo.test");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("do not match")).toBeVisible();
  await expect(page).toHaveURL("/login");
});

test("page scripts cannot read the session, and nothing is kept in web storage", async ({ page, context }) => {
  await signIn(page, "viewer");
  expect(await page.evaluate("document.cookie")).toBe("");
  expect(await page.evaluate("localStorage.length + sessionStorage.length")).toBe(0);
  expect((await context.cookies()).find((c) => c.name === "fleet_session")).toMatchObject({ httpOnly: true, sameSite: "Lax" });
});

test("all drivers load, but only the visible rows are in the page", async ({ page }) => {
  await signIn(page, "viewer");
  await expect(page.getByTestId("driver-count")).toHaveText("300 of 300 drivers");
  expect(await drivers(page).getByRole("listitem").count()).toBeLessThan(40);
});

test("search narrows the list and explains an empty result", async ({ page }) => {
  await signIn(page, "viewer");
  const search = page.getByRole("searchbox");
  await search.fill("CAI 1042");
  await expect(page.getByTestId("driver-count")).toHaveText("1 of 300 drivers");
  await search.fill("no such driver");
  await expect(page.getByText("No drivers match")).toBeVisible();
});

test("a dispatcher assigns a ride and another signed-in user sees it live", async ({ page, browser }) => {
  await signIn(page, "dispatcher");
  await openAvailableDriver(page);
  const plate = (await panel(page).getByText(/^CAI \d+$/).textContent())!;

  const context = await browser.newContext();
  const viewer = await context.newPage();
  await signIn(viewer, "viewer");
  await viewer.getByRole("searchbox").fill(plate);
  const row = drivers(viewer).getByRole("listitem");
  await expect(row).toContainText("Available");

  await panel(page).getByRole("button", { name: "Assign ride" }).click();
  await expect(page.getByTestId("driver-status")).toHaveText("To pickup");
  await expect(row).toContainText("To pickup");
  await context.close();
});

test("a dispatcher cancels a ride before pickup", async ({ page }) => {
  await signIn(page, "dispatcher");
  await openAvailableDriver(page);
  await panel(page).getByRole("button", { name: "Assign ride" }).click();
  await panel(page).getByRole("button", { name: "Cancel ride" }).click();
  await expect(page.getByTestId("driver-status")).toHaveText("Available");
});

test("the second of two dispatchers is told that the driver changed", async ({ page, browser }) => {
  const context = await browser.newContext();
  const colleague = await context.newPage();
  await signIn(colleague, "dispatcher");
  await signIn(page, "dispatcher");
  await openAvailableDriver(page);
  const plate = (await panel(page).getByText(/^CAI \d+$/).textContent())!;
  await colleague.getByRole("searchbox").fill(plate);
  await drivers(colleague).getByRole("listitem").getByRole("button").click();

  // Hold this dispatcher's request until the colleague's has been accepted.
  await page.route("**/drivers/*/assign", async (route) => {
    await panel(colleague).getByRole("button", { name: "Assign ride" }).click();
    await expect(colleague.getByTestId("driver-status")).toHaveText("To pickup");
    await route.continue();
  });
  await panel(page).getByRole("button", { name: "Assign ride" }).click();
  await expect(panel(page).getByRole("alert")).toContainText("status just changed");
  await context.close();
});

test("a change missed while offline appears after reconnecting", async ({ page, browser }) => {
  const network = await controlNetwork(page);
  await signIn(page, "viewer");
  const otherContext = await browser.newContext();
  const dispatcher = await otherContext.newPage();
  await signIn(dispatcher, "dispatcher");
  await openAvailableDriver(dispatcher);
  const plate = (await panel(dispatcher).getByText(/^CAI \d+$/).textContent())!;
  await page.getByRole("searchbox").fill(plate);
  const row = drivers(page).getByRole("listitem");
  await expect(row).toContainText("Available");

  await network.disconnect();
  await expect(page.getByRole("status").filter({ hasText: "Reconnecting" })).toBeVisible();
  await panel(dispatcher).getByRole("button", { name: "Assign ride" }).click();
  await expect(dispatcher.getByTestId("driver-status")).toHaveText("To pickup");
  await expect(row).not.toContainText("To pickup");

  network.reconnect();
  await expect(page.getByRole("status").filter({ hasText: "Live" })).toBeVisible({ timeout: 20_000 });
  await expect(row).not.toContainText("Available");
  await otherContext.close();
});

test("a viewer has no ride actions", async ({ page }) => {
  await signIn(page, "viewer");
  await openAvailableDriver(page);
  await expect(panel(page).getByRole("button", { name: "Assign ride" })).toHaveCount(0);
});

test("signing out returns to sign in and the dashboard stays closed", async ({ page }) => {
  await signIn(page, "viewer");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
  await page.goto("/");
  await expect(page).toHaveURL("/login");
});

test("when the session ends elsewhere, the open dashboard returns to sign in", async ({ page, context }) => {
  await signIn(page, "viewer");
  const { csrfToken } = await (await context.request.get(`${API}/auth/me`)).json();
  const headers = { origin: "http://localhost:3210", "x-csrf-token": csrfToken };
  expect((await context.request.post(`${API}/auth/logout`, { data: {}, headers })).status()).toBe(204);
  await expect(page).toHaveURL("/login");
});

test("clicking a driver on the map selects them", async ({ page }) => {
  await signIn(page, "viewer");
  await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  await openAvailableDriver(page); // the map centres on the chosen driver
  await panel(page).getByRole("button", { name: "Close" }).click();
  await expect(panel(page)).toBeHidden();
  await page.waitForTimeout(1500); // the camera moves for 500 ms, and a click would stop it halfway
  await page.getByTestId("map").click();
  await expect(panel(page)).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the map, list and driver panel fit without sideways scrolling", async ({ page }) => {
    await signIn(page, "dispatcher");
    await openAvailableDriver(page);
    await expect(panel(page).getByRole("button", { name: "Assign ride" })).toBeInViewport();
    expect(await page.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
  });
});

test("the real base map loads without console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, "viewer", { realMap: true });
  await expect(page.getByTestId("map")).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  expect(errors).toEqual([]);
});
