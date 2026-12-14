import { expect, test } from "@playwright/test";

test("Dark mode keeps its accessible name as the saved switch state changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/dashboard/playground?demo=1");
  const toggle = page.getByRole("switch");
  await expect(toggle).toHaveAccessibleName("Dark mode");
  await expect(toggle).toBeChecked();

  await page.getByRole("navigation", { name: "console" }).getByRole("button").last().press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveAccessibleName("Dark mode");
  await expect(toggle).toBeFocused();

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(toggle).toHaveAccessibleName("Dark mode");
  await expect(toggle).not.toBeChecked();
  await toggle.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveAccessibleName("Dark mode");
});
