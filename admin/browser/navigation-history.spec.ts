import { expect, test, type Page } from "@playwright/test";
import { fixtureNow, fixtureResponses } from "./fixtures/session";

const nav = (page: Page) => page.getByRole("navigation", { name: "console" });
const item = (page: Page, name: string) => nav(page).getByRole("button", { name, exact: true });

test("the navigation rail reveals the current destination reached outside the rail", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/dashboard/home?demo=1");
  await expect(item(page, "Dashboard")).toHaveAttribute("aria-current", "page");
  await page.evaluate(() => document.fonts.ready);
  if (isMobile) {
    await nav(page).evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await expect(item(page, "Catalog")).not.toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: "View catalog", exact: true }).focus();
  const sourceScroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  await expect(item(page, "Catalog")).toHaveAttribute("aria-current", "page");
  await expect(item(page, "Catalog")).toBeInViewport({ ratio: 1 });
  await expect(item(page, "Catalog")).not.toBeFocused();

  await page.goBack();
  await expect(item(page, "Dashboard")).toHaveAttribute("aria-current", "page");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(sourceScroll);
  await page.keyboard.press("Control+Home");
  await expect(item(page, "Dashboard")).toBeInViewport({ ratio: 1 });
  await item(page, "Dashboard").press("Tab");
  await expect(item(page, "Catalog")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(item(page, "Playground")).toBeFocused();
  await page.goForward();
  await expect(item(page, "Catalog")).toHaveAttribute("aria-current", "page");
  await expect(item(page, "Playground")).toBeFocused();
  await expect(item(page, "Playground")).toBeInViewport({ ratio: 1 });
});

for (const scrollAway of [false, true]) {
  test(`font swap keeps ${scrollAway ? "the user's scroll position" : "the current section visible"} in narrow navigation`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "Only narrow navigation scrolls horizontally");
    await page.setViewportSize({ width: 320, height: 720 });
    const font = Promise.withResolvers<void>();
    await page.route("**/archivo-*.woff2", async route => { await font.promise; await route.continue(); });
    const current = item(page, "Subscriptions");
    try {
      await page.goto("/dashboard/subscriptions?demo=1", { waitUntil: "domcontentloaded" });
      await expect(current).toHaveAttribute("aria-current", "page");
      await expect(current).toBeInViewport({ ratio: 1 });
      await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe("loading");
      if (scrollAway) {
        await current.hover();
        await page.mouse.wheel(-800, 0);
        await expect(item(page, "Dashboard")).toBeInViewport({ ratio: 1 });
      }
    } finally {
      font.resolve();
    }
    await page.evaluate(() => document.fonts.ready);
    await expect(scrollAway ? item(page, "Dashboard") : current).toBeInViewport({ ratio: 1 });
    if (scrollAway) await expect(current).not.toBeInViewport();
  });
}

for (const role of ["user", "admin"] as const) {
  test(role + " navigation keeps the current page and keyboard focus together through history", async ({ page }) => {
    const demo = role === "user" ? "?demo=user" : "?demo=1";
    const end = role === "user" ? "Dashboard" : "Access";
    const lastPath = role === "user" ? "home" : "access";
    async function expectPage(name: string, path: string) {
      await expect(page).toHaveURL(url => url.pathname === "/dashboard/" + path && url.search === demo);
      await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
      await expect(page).toHaveTitle(`${name} · ClawRouter Console`);
      await expect(nav(page).locator('[aria-current="page"]')).toHaveText(name);
    }
    await page.goto("/dashboard/home" + demo);
    await expectPage("Dashboard", "home");
    await item(page, "Catalog").click(); // Ordinary pointer navigation is unchanged.
    await expectPage("Catalog", "catalog");
    await item(page, "Playground").focus();
    await page.keyboard.press("Enter");
    await item(page, end).focus();
    await page.keyboard.press("Enter");
    await expectPage(end, lastPath);

    await page.goBack();
    await expect(item(page, "Playground")).toBeFocused();
    await expectPage("Playground", "playground");
    await page.keyboard.press("Enter"); // Must not jump back to the page just left.
    await page.goForward();
    await expect(item(page, end)).toBeFocused();
    await expectPage(end, lastPath);

    // A keyboard user exploring a different nav item hasn't activated it.
    await item(page, "Catalog").focus();
    await page.goBack();
    await expectPage("Playground", "playground");
    await expect(item(page, "Catalog")).toBeFocused();
    await page.reload();
    await expectPage("Playground", "playground");
    if (role === "user") await expect(item(page, "Access")).toHaveCount(0);
  });
}

for (const role of ["user", "admin"] as const) {
  test(role + " keyboard history restores the last navigation item on the rail", async ({ page }) => {
    const demo = role === "user" ? "?demo=user" : "?demo=1";
    const name = role === "user" ? "Playground" : "Subscriptions";
    const destination = item(page, name);
    const path = "/dashboard/" + name.toLowerCase();
    const dashboard = item(page, "Dashboard");
    await page.goto(path + demo);
    await expect(destination).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Skip to main content" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dashboard).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dashboard).toHaveAttribute("aria-current", "page");

    for (let visit = 0; visit < 2; visit++) {
      await page.goBack();
      await expect(page).toHaveTitle(`${name} · ClawRouter Console`);
      await expect(destination).toHaveAttribute("aria-current", "page");
      await expect(destination).toBeFocused();
      await expect(destination).toBeInViewport({ ratio: 1 });
      if (visit === 0) {
        await page.goForward();
        await expect(dashboard).toBeFocused();
        await expect(dashboard).toHaveAttribute("aria-current", "page");
      }
    }
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(url => url.pathname === path && url.search === demo);
    await expect(destination).toHaveAttribute("aria-current", "page");
  });
}

test("Back does not move pointer focus or undo independent rail scrolling", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only the narrow rail scrolls horizontally");
  await page.setViewportSize({ width: 320, height: 720 });
  const dashboard = item(page, "Dashboard");
  await page.goto("/dashboard/subscriptions?demo=1");
  await page.evaluate(() => document.fonts.ready);
  await dashboard.tap();
  await expect(dashboard).toBeFocused();
  await page.goBack();
  await expect(item(page, "Subscriptions")).toHaveAttribute("aria-current", "page");
  await expect(dashboard).toBeFocused();

  for (const delta of [50, 800]) {
    await dashboard.press("Enter");
    await expect(dashboard).toHaveAttribute("aria-current", "page");
    await dashboard.hover();
    await page.mouse.wheel(delta, 0);
    if (delta === 50) {
      await expect(dashboard).not.toBeInViewport({ ratio: 1 });
      await expect(dashboard).toBeInViewport();
    } else {
      await expect(dashboard).not.toBeInViewport();
    }
    const offset = await nav(page).evaluate(el => el.scrollLeft);
    await page.goBack();
    await expect(item(page, "Subscriptions")).toHaveAttribute("aria-current", "page");
    await expect(dashboard).toBeFocused();
    expect(await nav(page).evaluate(el => el.scrollLeft)).toBe(offset);
  }
});

test("background refresh leaves a focused catalog editor and its draft alone", async ({ page }) => {
  await page.clock.setFixedTime(fixtureNow);
  await page.route("**/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/session/avatar") return route.fulfill({ status: 204 });
    return route.fulfill({ status: path in fixtureResponses ? 200 : 404, json: fixtureResponses[path] ?? {} });
  });
  await page.goto("/dashboard/catalog");
  const stamp = page.locator(".connectionMeta time");
  await expect(stamp).toHaveAttribute("datetime", new Date(fixtureNow).toISOString());
  const search = page.getByRole("textbox", { name: "search catalog" });
  await search.fill("work in progress");
  const later = fixtureNow + 60_000;
  await page.clock.setFixedTime(later);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(stamp).toHaveAttribute("datetime", new Date(later).toISOString());
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("work in progress");
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText("Catalog");
});

test.describe("Catalog launch return focus", () => {
  test.use({ hasTouch: true });
  const launch = (page: Page) => page.getByRole("button", { name: "Try in playground", exact: true });
  const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true, level: 1 });

  async function openTavily(page: Page) {
    await page.goto("/dashboard/catalog?demo=user");
    await page.getByRole("textbox", { name: "search catalog" }).fill("tavily");
    await expect(page.locator(".inspectorHeader h2")).toHaveText("Tavily");
  }

  test("Back restores the same keyboard launch action without moving the viewport", async ({ page }) => {
    await openTavily(page);
    // Follow the member's tab order from the filtered result through the inspector.
    await page.locator(".tableRow").press("Tab");
    await expect(page.getByRole("link", { name: "Proxy route API reference (opens in a new tab)", exact: true })).toBeFocused();
    for (const name of ["Operation", "Model or request"]) {
      await page.keyboard.press("Tab");
      await expect(page.getByRole("combobox", { name, exact: true })).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(launch(page)).toBeFocused();
    const sourceScroll = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("Enter");
    await expect(heading(page, "Playground")).toBeVisible();
    for (let visit = 0; visit < 2; visit++) {
      await page.goBack();
      await expect(heading(page, "Catalog")).toBeVisible();
      await expect(page.locator(".inspectorHeader h2")).toHaveText("Tavily");
      await expect(launch(page)).toBeFocused();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(sourceScroll);
      await page.goForward();
      await expect(heading(page, "Playground")).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Inspect assistant response" })).toHaveCount(0);
  });

  test("only the Catalog entry that launched Playground restores its action", async ({ page }) => {
    await openTavily(page);
    await launch(page).press("Enter");
    await expect(heading(page, "Playground")).toBeVisible();
    await item(page, "Catalog").press("Enter");
    await expect(launch(page)).toBeEnabled();
    await item(page, "Playground").press("Enter"); // Same Catalog URL and service, different departure.
    await page.getByRole("combobox", { name: "Provider", exact: true }).focus();
    await page.goBack();
    await expect(heading(page, "Catalog")).toBeVisible();
    await expect(launch(page)).not.toBeFocused();
    await page.goBack();
    await expect(heading(page, "Playground")).toBeVisible();
    await page.goBack();
    await expect(launch(page)).toBeFocused();
  });

  test("a Catalog history entry cannot focus another service's launch action", async ({ page }) => {
    await openTavily(page);
    await launch(page).press("Enter");
    await expect(heading(page, "Playground")).toBeVisible();
    await item(page, "Catalog").press("Enter"); // A second entry with the same URL.
    const search = page.getByRole("textbox", { name: "search catalog" });
    await search.fill("OpenAI");
    await page.locator(".tableRow").filter({ has: page.getByText("OpenAI", { exact: true }) }).press("Enter");
    await expect(page.locator(".inspectorHeader h2")).toHaveText("OpenAI");
    await page.goBack();
    await expect(heading(page, "Playground")).toBeVisible();
    await page.goBack(); // The launch from this Catalog entry was for Tavily.
    await expect(heading(page, "Catalog")).toBeVisible();
    await expect(page.locator(".inspectorHeader h2")).toHaveText("OpenAI");
    await expect(launch(page)).toBeEnabled();
    await expect(launch(page)).not.toBeFocused();
  });

  test("returning after a touch launch does not move focus to the action", async ({ page }) => {
    await openTavily(page);
    await launch(page).tap();
    await expect(heading(page, "Playground")).toBeVisible();
    await page.goBack();
    await expect(heading(page, "Catalog")).toBeVisible();
    await expect(launch(page)).not.toBeFocused();
  });
});
