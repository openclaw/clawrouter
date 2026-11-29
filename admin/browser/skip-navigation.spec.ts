import { expect, test } from "@playwright/test";

for (const role of ["user", "admin"] as const) {
  test(`signed-in ${role} can bypass or use the console navigation`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const path = "/dashboard/catalog?demo=" + (role === "user" ? "user" : "1");
    await page.goto(path);
    const nav = page.getByRole("navigation", { name: "console" });
    const dashboard = nav.getByRole("button", { name: "Dashboard" });
    await expect(dashboard).toBeVisible();
    const skip = page.getByRole("button", { name: "Skip to main content" });
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport({ ratio: 1 });
    // At its visible location the shortcut itself receives pointer hits only while focused.
    const hitsShortcut = () => skip.evaluate(el => {
      const box = el.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
    });
    expect(await hitsShortcut()).toBe(true);
    // Ignore the shortcut to take the ordinary navigation path, or go back and use it.
    await page.keyboard.press("Tab");
    await expect(dashboard).toBeFocused();
    expect(await hitsShortcut()).toBe(false);
    await page.keyboard.press("Shift+Tab");
    await expect(skip).toBeFocused();
    const url = page.url();
    const entries = await page.evaluate(() => history.length);
    await page.keyboard.press("Enter");
    const main = page.getByRole("main", { name: "Catalog" });
    await expect(main).toBeFocused();
    await expect(main.getByRole("navigation")).toHaveCount(0);
    expect(await hitsShortcut()).toBe(false);
    await page.keyboard.press("Tab");
    const search = main.getByRole("textbox", { name: "search catalog" });
    await expect(search).toBeFocused();
    await expect(search).toBeInViewport({ ratio: 1 });
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => history.length)).toBe(entries);
  });
}
