import { expect, test } from "@playwright/test";

test("Catalog keeps the exact conversation endpoint through Playground and Back", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });
  const writes: string[] = [];
  page.on("request", req => { if (req.method() !== "GET") writes.push(req.url()); });
  await page.goto("/dashboard/catalog?demo=user");
  const search = page.getByRole("textbox", { name: "search catalog" });
  const launch = page.getByRole("button", { name: "Try in playground", exact: true });
  for (const path of ["/v1/responses", "/v1/chat/completions"]) {
    const query = "  " + path.toUpperCase() + "  ";
    await search.fill(query);
    await page.locator(".tableRow").filter({ has: page.getByText("OpenAI", { exact: true }) }).press("Enter");
    await expect(page.locator(".inspectorHeader h2")).toHaveText("OpenAI");
    await launch.press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/dashboard/playground" && url.search === "?demo=user");
    const endpoint = page.getByRole("combobox", { name: "Endpoint", exact: true });
    await expect(endpoint).toHaveValue(path);
    await expect(page.locator(".chatFacts")).toContainText("/v1/playground" + path);
    await page.getByText("Preview request", { exact: true }).click();
    const preview = page.getByRole("region", { name: "Draft request payload" });
    await expect(preview).toContainText(path === "/v1/responses" ? '"input": [' : '"messages": [');
    await expect(page.getByRole("button", { name: "Inspect assistant response" })).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(url => url.pathname === "/dashboard/catalog" && url.search === "?demo=user");
    await expect(search).toHaveValue(query);
    await expect(page.locator(".inspectorHeader h2")).toHaveText("OpenAI");
  }
  expect(writes).toEqual([]);
});
