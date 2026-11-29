import { chooseFixtureOffer } from "./catalog-fixture";
import { expect, test, type Page } from "@playwright/test";

const provider = (page: Page) => page.getByRole("combobox", { name: "Provider", exact: true });
const body = (page: Page) => page.getByRole("textbox", { name: "JSON request body" });
const exchanges = (page: Page) => page.locator(".chatExchange");
const draft = '{ "urls": ["https://example.com/second-guide"] }';
const invalid = '{ "urls": ["https://example.com/second-guide"], }';

for (const corrected of [false, true]) {
  test(`returning to a service keeps the ${corrected ? "corrected" : "invalid"} unsent body`, async ({ page }) => {
    await page.goto("/dashboard/playground?demo=user");
    const message = page.getByRole("textbox", { name: "Message", exact: true });
    await message.fill("Model draft");
    await chooseFixtureOffer(page, "tavily", "extract · JSON");
    // Complete one synthetic turn, then start a different, unsent request.
    await body(page).fill('{"urls":["https://example.com/first-guide"]}');
    await body(page).press("Enter");
    await expect(exchanges(page)).toHaveCount(1);
    await body(page).fill(invalid);
    await body(page).press("Enter");
    await expect(body(page)).toHaveAccessibleDescription(/Not sent/);
    if (corrected) await body(page).fill(draft);

    await chooseFixtureOffer(page, "openai", "responses", "openai/gpt-6-astra");
    await expect(message).toHaveValue("Model draft");
    await message.press("Tab");
    await expect(provider(page)).toBeFocused();
    await provider(page).press("t"); // Native select type-ahead: Tavily.
    await page.getByRole("combobox", { name: "Operation", exact: true }).selectOption({ label: "extract · JSON" });
    await page.getByRole("combobox", { name: "Model or request", exact: true }).selectOption({ label: "Custom JSON request" });
    await expect(page.locator(".chatHeader strong")).toHaveText("tavily / extract");
    await expect(body(page)).toHaveValue(corrected ? draft : invalid);
    await expect(exchanges(page)).toHaveCount(1);
    if (!corrected) {
      await body(page).press("Enter");
      await expect(body(page)).toHaveAccessibleDescription(/Not sent/);
      await expect(body(page)).toBeFocused();
      await expect(exchanges(page)).toHaveCount(1);
      await body(page).fill(draft);
    }
    await body(page).press("Enter");
    await expect(exchanges(page)).toHaveCount(2);
    expect(JSON.parse(await page.locator(".debugPayload").innerText()).body).toEqual(JSON.parse(draft));
  });
}

test("return to an edited Catalog route; a different service gets its own preset", async ({ page }) => {
  await page.goto("/dashboard/catalog?demo=user");
  await page.getByRole("textbox", { name: "search catalog" }).fill("/v1/proxy/tavily/search");
  await page.getByRole("button", { name: "Try in playground" }).press("Enter");
  const search = '{ "query": "Field guide", "max_results": 7 }';
  await body(page).fill(search);
  await chooseFixtureOffer(page, "openai", "responses", "openai/gpt-6-astra");
  await chooseFixtureOffer(page, "tavily", "search · JSON");
  await expect(page.locator(".chatHeader strong")).toHaveText("tavily / search");
  await expect(body(page)).toHaveValue(search);

  await chooseFixtureOffer(page, "tavily", "extract · JSON");
  expect(JSON.parse(await body(page).inputValue())).toEqual({ urls: ["https://example.com"] });
  await body(page).fill(draft);
  await chooseFixtureOffer(page, "openai", "responses", "openai/gpt-6-astra");
  await expect(provider(page).getByRole("option", { name: "Firecrawl" })).toHaveCount(0);
  await chooseFixtureOffer(page, "tavily", "search · JSON");
  await expect(body(page)).not.toHaveValue(draft);
  expect(JSON.parse(await body(page).inputValue())).toEqual({ query: "OpenClaw", max_results: 1 });
  await expect(exchanges(page)).toHaveCount(0);
});

test("Catalog reopens the member's unsent service draft after a model visit", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", req => { if (req.method() !== "GET") writes.push(req.url()); });
  const nav = page.getByRole("navigation", { name: "console" });
  const search = page.getByRole("textbox", { name: "search catalog" });
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  const launch = async (query: string) => {
    await search.fill(query);
    const service = query.startsWith("/v1/proxy/tavily/") ? "Tavily" : "OpenAI";
    await page.locator(".tableRow").filter({ has: page.getByText(service, { exact: true }) }).click();
    await page.getByRole("button", { name: "Try in playground", exact: true }).press("Enter");
  };
  const route = "/v1/proxy/tavily/search";
  const request = '{ "query": "Coastal field guides", "max_results": 7 }';
  await page.goto("/dashboard/catalog?demo=user");
  await launch(route);
  await body(page).fill(request);
  await nav.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.goBack();
  await expect(body(page)).toHaveValue(request);
  await page.goBack();
  await expect(search).toHaveValue(route);
  await page.goForward();
  await expect(body(page)).toHaveValue(request);

  await nav.getByRole("button", { name: "Catalog", exact: true }).click();
  await launch("openai/gpt-5.6");
  await expect(message).not.toHaveValue(request);
  await message.fill("Summarize my field notes.");
  await page.goBack();
  await launch(route);
  await expect(page.locator(".chatHeader strong")).toHaveText("tavily / search");
  await expect(body(page)).toHaveValue(request);

  await page.goBack();
  await launch("/v1/proxy/tavily/extract");
  expect(JSON.parse(await body(page).inputValue())).toEqual({ urls: ["https://example.com"] });
  await page.goBack();
  await launch("openai/gpt-5.6");
  await expect(message).toHaveValue("Summarize my field notes.");
  await expect(exchanges(page)).toHaveCount(0);
  expect(writes).toEqual([]);
});
