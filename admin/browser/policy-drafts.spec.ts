import { openLegacyUsage } from "./fixtures/legacy-usage";
import { expect, test, type Page, type Route } from "@playwright/test";
import type { AccessPolicy, AdminBootstrapResponse, AdminUsageRow, PolicyBinding, UsageSnapshot } from "../src/ui-types";

for (const existing of [true, false]) {
  test(`keyboard discard returns to the ${existing ? "selected" : "new"} policy editor`, async ({ page }) => {
    const state = await fixture(page);
    await open(page);
    if (!existing) await page.getByRole("button", { name: "New policy", exact: true }).press("Enter");
    const field = existing ? tenant(page) : policyId(page);
    const discard = page.getByRole("button", { name: "Discard changes", exact: true });
    await field.fill("unsaved");

    await discard.press("Enter");
    await expect(field).toHaveValue(existing ? "default" : "");
    await expect(discard).toHaveCount(0);
    expect(state.writes).toHaveLength(0);
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
  });
}

test("pointer discard stays at the policy actions", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("unsaved");
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(tenant(page)).toHaveValue("default");
  await expect(tenant(page)).not.toBeFocused();
  await expect(save(page)).toBeInViewport();
  expect(state.writes).toHaveLength(0);
});

for (const valid of [true, false]) {
  test(`Enter in the service filter leaves a ${valid ? "valid" : "budget-invalid"} policy draft alone`, async ({ page }) => {
    const state = await fixture(page);
    await open(page);
    await tenant(page).fill("draft-tenant");
    const monthly = page.getByRole("textbox", { name: "monthly budget ($)", exact: true });
    if (!valid) await monthly.fill("0.0000004");
    const filter = page.getByPlaceholder("filter services");
    await filter.fill("test");
    await filter.press("Enter");
    await expect(filter).toBeFocused();
    await expect(page.getByRole("checkbox", { name: /^Test provider/ })).toBeVisible();
    await expect(save(page)).toBeEnabled();
    await expect(page.getByRole("alert").filter({ hasText: /Monthly budget/ })).toHaveCount(0);
    expect(state.writes).toHaveLength(0);

    if (!valid) {
      await save(page).press("Enter");
      await expect(monthly).toBeFocused();
      await expect(monthly).toHaveAccessibleDescription(/Monthly budget/);
    }
    await page.getByRole("button", { name: "Discard changes" }).press("Enter");
    await expect(tenant(page)).toHaveValue("default");
    await expect(monthly).toHaveValue("");
    expect(state.writes).toHaveLength(0);

    await tenant(page).fill("ready-to-save");
    await tenant(page).press("Enter");
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0].request().postDataJSON()).toMatchObject({ policyId: "policy_a", tenantId: "ready-to-save" });
    await state.commit(0);
    await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("ready-to-save");
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`policy budgets reject inexact dollars before a keyboard save (${theme})`, async ({ page }) => {
    const state = await fixture(page);
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const budget = (period: string) => page.getByRole("textbox", { name: new RegExp(`^${period} budget`) });
    const alert = page.getByRole("tabpanel", { name: /^Policies/ }).getByRole("alert");
    await budget("daily").fill("0.000001");
    await budget("monthly").fill("0.0000004");
    await save(page).press("Enter");
    await expect(alert).toContainText(/Monthly budget.*\$0\.000001/);
    await expect(alert).toBeInViewport();
    await expect(budget("monthly")).toBeFocused();
    await expect(budget("monthly")).toHaveAttribute("aria-invalid", "true");
    await expect(budget("monthly")).toHaveAccessibleDescription(/Monthly budget.*\$0\.000001/);
    await expect(budget("monthly")).toHaveValue("0.0000004");
    await expect(budget("daily")).toHaveValue("0.000001");
    await expect(budget("weekly")).toHaveValue("");
    expect(state.writes).toHaveLength(0);

    await budget("monthly").fill(".00000100");
    await budget("daily").fill("1.00000100000000001");
    await budget("daily").press("Enter");
    await expect(alert).toContainText(/Daily budget.*\$0\.000001/);
    await expect(budget("daily")).toHaveValue("1.00000100000000001");
    expect(state.writes).toHaveLength(0);

    await budget("daily").fill("0");
    await budget("weekly").fill("9007199254.740992");
    await save(page).press("Enter");
    await expect(alert).toContainText(/Weekly budget.*9,007,199,254\.740991/);
    await expect(budget("weekly")).toBeFocused();
    expect(state.writes).toHaveLength(0);

    await budget("weekly").fill("");
    await budget("weekly").press("Enter");
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0].request().postDataJSON()).toMatchObject({ monthlyBudgetMicros: 1, dailyBudgetMicros: 0, weeklyBudgetMicros: null });
    await state.commit(0);
    await expect(alert).toHaveCount(0);
    await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  });
}

test("saving reveals a collapsed invalid routing field without writing", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  const routing = page.locator("summary").filter({ hasText: "Grant routing" });
  await routing.press("Enter");
  const reserve = page.getByRole("spinbutton", { name: "Included quota reserve (%)" });
  await reserve.fill("51");
  await routing.press("Enter");
  await expect(reserve).toBeHidden();
  await page.getByRole("button", { name: "Save policy", exact: true }).press("Enter");
  await expect(reserve).toBeVisible();
  await expect(reserve).toBeFocused();
  expect(state.writes).toHaveLength(0);
});

test("a policy with fractional routing percentages saves from the keyboard without rounding", async ({ page }) => {
  const state = await fixture(page);
  Object.assign(state.policies[0].grantRouting, { switchAtUsedPercent: 87.5, hysteresisPercent: 2.25 });
  await open(page);
  await page.locator("summary").filter({ hasText: "Grant routing" }).press("Enter");
  const threshold = page.getByRole("spinbutton", { name: "switch at used (%)" });
  const margin = page.getByRole("spinbutton", { name: "switch margin (%)" });
  // A non-threshold strategy still round-trips these settings on unrelated saves.
  await expect(threshold).toBeDisabled();
  await expect(threshold).toHaveValue("87.5");
  await tenant(page).fill("research");
  await tenant(page).press("Enter");
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].request().postDataJSON()).toMatchObject({ tenantId: "research", grantRouting: { switchAtUsedPercent: 87.5, hysteresisPercent: 2.25 } });
  await state.commit(0);
  await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("research");

  await page.getByRole("combobox", { name: "selection", exact: true }).selectOption("threshold");
  await threshold.fill("99.75");
  await margin.fill("100.1");
  await save(page).press("Enter");
  await expect(margin).toBeFocused();
  expect(await margin.evaluate(input => (input as HTMLInputElement).validity.rangeOverflow)).toBe(true);
  expect(state.writes).toHaveLength(1);
  await margin.fill("0.125");
  await margin.press("Enter");
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].request().postDataJSON().grantRouting).toMatchObject({ strategy: "threshold", switchAtUsedPercent: 99.75, hysteresisPercent: 0.125 });
  await state.commit(1);
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
});

test("request prices display dollars and save existing and edited values as microdollars", async ({ page }) => {
  const state = await fixture(page);
  Object.assign(state.policies[0], { requestCostMicros: 1000, requestCostsMicros: { "search.web": 1000, "llm.responses": 0 } });
  await open(page);
  const fixed = page.getByRole("textbox", { name: "Fixed request cost ($)", exact: true });
  const capabilities = page.getByRole("textbox", { name: "Price per request by capability ($) · JSON object", exact: true });
  await expect(fixed).toHaveValue("0.001");
  await expect(capabilities).toHaveValue('{\n  "search.web": 0.001,\n  "llm.responses": 0\n}');
  await tenant(page).fill("price-roundtrip");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].request().postDataJSON()).toMatchObject({ requestCostMicros: 1000, requestCostsMicros: { "search.web": 1000, "llm.responses": 0 } });
  await state.commit(0);
  await expect(save(page)).toBeEnabled();
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  await fixed.fill("0.000001");
  await capabilities.fill('{"search.web":0.0015,"llm.responses":0}');
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].request().postDataJSON()).toMatchObject({ requestCostMicros: 1, requestCostsMicros: { "search.web": 1500, "llm.responses": 0 } });
  await state.commit(1);
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  await fixed.fill("0.0000001");
  await save(page).click();
  await expect(page.getByRole("tabpanel", { name: /^Policies/ }).getByText(/six decimal places/)).toBeVisible();
  expect(state.writes).toHaveLength(2);
});

test("keyboard save brings invalid request prices back into view without changing the draft", async ({ page }) => {
  const state = await fixture(page);
  Object.assign(state.policies[0], { requestCostMicros: Number.MAX_SAFE_INTEGER, requestCostsMicros: { "search.web": 1 } });
  await open(page);
  const fixed = page.getByRole("textbox", { name: "Fixed request cost ($)", exact: true });
  const capabilities = page.getByRole("textbox", { name: /^Price per request by capability/ });
  const alerts = page.locator(".grantEditor").getByRole("alert");

  await fixed.fill("0.0000001");
  await capabilities.fill('{"search.web":');
  await expect(alerts).toHaveCount(0);
  await save(page).press("Enter");
  await expect(fixed).toBeFocused();
  await expect(fixed).toBeInViewport();
  await expect(fixed).toHaveAccessibleDescription(/six decimal places/);
  await expect(capabilities).toHaveAccessibleDescription(/JSON object/);
  await expect(fixed).toHaveValue("0.0000001");
  await expect(capabilities).toHaveValue('{"search.web":');

  await fixed.fill(".00000100");
  await capabilities.fill('{"search":0}');
  await expect(alerts).toHaveCount(0);
  await save(page).press("Enter");
  await expect(capabilities).toBeFocused();
  await expect(capabilities).toBeInViewport();
  await expect(capabilities).toHaveAccessibleDescription(/capability IDs.*search.web/);
  await expect(fixed).toHaveValue(".00000100");
  await page.getByRole("button", { name: "Discard changes" }).press("Enter");
  await expect(fixed).toHaveValue("9007199254.740991");
  await expect(capabilities).toHaveValue('{\n  "search.web": 0.000001\n}');
  await expect(alerts).toHaveCount(0);
  expect(state.writes).toHaveLength(0);

  await fixed.fill("0");
  await capabilities.fill("");
  await fixed.press("Enter");
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].request().postDataJSON()).toMatchObject({ requestCostMicros: 0, requestCostsMicros: null });
  await state.commit(0);
});

for (const draft of ["selected policy", "New policy"] as const) {
  test(`Catalog Add opens Policies from Bindings and Upstream while preserving the ${draft} draft`, async ({ page }) => {
    const state = await fixture(page);
    state.providers.push({ id: "other-provider", display_name: "Other provider", class: "test", service_kind: "model_provider", capabilities: [] });
    state.policies[1].providers = ["other-provider"];
    const mutations: string[] = [];
    let dialogs = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/v1/") && request.method() !== "GET") mutations.push(request.method());
    });
    page.on("dialog", async (dialog) => { dialogs += 1; await dialog.dismiss(); });
    await open(page);
    await expect(row(page, "policy_a")).toHaveClass(/selected/);
    if (draft === "New policy") {
      await page.getByRole("button", { name: "New policy", exact: true }).click();
      await policyId(page).fill("catalog_new");
      await page.getByText("Apply a template", { exact: true }).press("Enter");
      await page.getByRole("button", { name: "service", exact: true }).click();
      await page.getByRole("checkbox", { name: /^Test provider/ }).uncheck();
    } else await row(page, "policy_b").click();
    await tenant(page).fill("catalog-draft");
    await page.getByRole("combobox", { name: "status", exact: true }).selectOption("disabled");
    await page.getByRole("textbox", { name: "monthly budget ($)", exact: true }).fill("37");
    await expect(page.getByRole("checkbox", { name: /^Test provider/ })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /^Other provider/ })).toBeChecked();

    for (const resource of ["Bindings", "Upstream"]) {
      await page.getByRole("tab", { name: new RegExp(`^${resource}`) }).click();
      await expect(page.getByRole("tab", { name: new RegExp(`^${resource}`) })).toHaveAttribute("aria-selected", "true");
      await page.getByRole("button", { name: "Catalog", exact: true }).click();
      const configure = page.getByRole("button", { name: "Configure providers", exact: true });
      if (await configure.count()) await configure.click();
      await row(page, "Test provider").click();
      const add = page.getByRole("button", { name: "Add to selected policy", exact: true });
      await add.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/dashboard\/access$/);
      await expect(page.getByRole("tab", { name: /^Policies/ })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: new RegExp(`^${resource}`) })).toHaveAttribute("aria-selected", "false");
      await page.getByRole("tabpanel", { name: /^Policies/ }).focus();
      await page.keyboard.press("Shift+Tab");
      await expect(page.getByRole("tab", { name: /^Policies/ })).toBeFocused();
      await expect(page.getByRole("tablist").locator('[tabindex="0"]')).toHaveCount(1);
      await expect(policyId(page)).toHaveValue(draft === "New policy" ? "catalog_new" : "policy_b");
      await expect(tenant(page)).toHaveValue("catalog-draft");
      await expect(page.getByRole("combobox", { name: "status", exact: true })).toHaveValue("disabled");
      await expect(page.getByRole("textbox", { name: "monthly budget ($)", exact: true })).toHaveValue("37");
      await expect(page.getByRole("checkbox", { name: /^Test provider/ })).toBeChecked();
      await expect(page.getByRole("checkbox", { name: /^Other provider/ })).toBeChecked();
      await expect(page.locator(".serviceAccessHeader span")).toHaveText("2 selected · 2 shown");
      await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
      await expect(save(page)).toBeEnabled();
      if (draft === "New policy") {
        await expect(policyId(page)).not.toHaveAttribute("readonly", "");
        await expect(page.locator(".tableRow.selected")).toHaveCount(0);
      } else {
        await expect(policyId(page)).toHaveAttribute("readonly", "");
        await expect(row(page, "policy_b")).toHaveClass(/selected/);
      }
      expect(dialogs).toBe(0);
      expect(mutations).toEqual([]);
      expect(state.writes).toHaveLength(0);
    }
    expect(state.policies).toHaveLength(2);
    expect(state.policies[1]).toMatchObject({ policyId: "policy_b", tenantId: "default", providers: ["other-provider"] });
  });
}

for (const draft of ["selected", "New"] as const) {
  test(`manual resource tabs preserve the ${draft} policy draft without a save or discard`, async ({ page }) => {
    const state = await fixture(page);
    let dialogs = 0;
    page.on("dialog", async (dialog) => { dialogs += 1; await dialog.dismiss(); });
    await open(page);
    if (draft === "New") {
      await page.getByRole("button", { name: "New policy", exact: true }).click();
      await policyId(page).fill("keyboard_new");
    } else await row(page, "policy_b").click();
    await tenant(page).fill("keyboard-draft");
    await page.getByRole("textbox", { name: "monthly budget ($)", exact: true }).fill("37");
    await page.getByRole("tab", { name: /^Policies/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tabpanel", { name: /^Policies/ })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("tabpanel", { name: /^Credentials/ })).toBeVisible();
    await expect(tenant(page)).toHaveCount(0);
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await expect(policyId(page)).toHaveValue(draft === "New" ? "keyboard_new" : "policy_b");
    await expect(tenant(page)).toHaveValue("keyboard-draft");
    await expect(page.getByRole("textbox", { name: "monthly budget ($)", exact: true })).toHaveValue("37");
    await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
    if (draft === "New") await expect(page.locator(".tableRow.selected")).toHaveCount(0);
    else await expect(row(page, "policy_b")).toHaveClass(/selected/);
    expect(state.writes).toHaveLength(0);
    expect(dialogs).toBe(0);
  });
}

test("a held policy save retains later edits across keyboard resource activation", async ({ page }) => {
  const state = await fixture(page);
  let dialogs = 0;
  page.on("dialog", async (dialog) => { dialogs += 1; await dialog.dismiss(); });
  await open(page);
  await row(page, "policy_b").click();
  await tenant(page).fill("submitted-b");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  await tenant(page).fill("later-b");
  await page.getByRole("tab", { name: /^Policies/ }).focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tabpanel", { name: /^Fusion/ })).toBeVisible();
  state.failBootstrap = true;
  await state.commit(0, { tenantId: "canonical-b" });
  await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
  await page.keyboard.press("Home");
  await page.keyboard.press("Space");
  await expect(row(page, "policy_b").locator('[data-label="tenant"]')).toHaveText("canonical-b");
  await expect(policyId(page)).toHaveValue("policy_b");
  await expect(tenant(page)).toHaveValue("later-b");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
  await expect(save(page)).toBeEnabled();
  expect(state.writes).toHaveLength(1);
  expect(state.writes[0].request().postDataJSON()).toMatchObject({ policyId: "policy_b", tenantId: "submitted-b" });
  expect(dialogs).toBe(0);
});

for (const initialOutcome of ["success", "failure then retry"] as const) {
  test(`initial policy loading preserves an early New draft through ${initialOutcome} without overwriting an existing ID`, async ({ page }) => {
    const state = await fixture(page);
    state.holdBootstrap = true;
    await page.goto("/dashboard/access");
    await expect.poll(() => state.reads.length).toBe(1);
    await page.getByRole("button", { name: "New policy", exact: true }).click();
    await policyId(page).fill("policy_a");
    await page.getByText("Apply a template", { exact: true }).press("Enter");
    await page.getByRole("button", { name: "service", exact: true }).click();
    await tenant(page).fill("early-new-draft");
    await expect(page.getByText(/Saving is unavailable until policies load/)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await tenant(page).focus();
    await page.keyboard.press("Enter");
    expect(state.writes).toHaveLength(0);
    state.holdBootstrap = false;
    if (initialOutcome === "failure then retry") {
      await state.reads[0].route.fulfill({ status: 503, body: "reporting unavailable" });
      await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
      await expect(save(page)).toBeDisabled();
      await expect(tenant(page)).toHaveValue("early-new-draft");
      await page.getByRole("button", { name: "Retry refresh", exact: true }).click();
    } else await state.reads[0].route.fulfill({ json: state.reads[0].body });
    await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("default");
    await expect(save(page)).toBeEnabled();
    await expect(page.getByText(/Saving is unavailable until policies load/)).toHaveCount(0);
    await expect(tenant(page)).toHaveValue("early-new-draft");
    await expect(policyId(page)).not.toHaveAttribute("readonly", "");
    await save(page).click();
    await expect(page.locator(".inspector .inlineError")).toContainText("policy id already exists");
    expect(state.writes).toHaveLength(0);
    await policyId(page).fill("policy_new");
    await save(page).click();
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0].request().postDataJSON()).toMatchObject({ policyId: "policy_new", tenantId: "early-new-draft" });
    await state.commit(0);
    await expect(row(page, "policy_new").locator('[data-label="tenant"]')).toHaveText("early-new-draft");
    await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("default");
  });
}

for (const destination of ["other policy", "New", "same policy"] as const) {
  test(`a held save keeps later edits to ${destination} and releases admission before refresh`, async ({ page }) => {
    const state = await fixture(page);
    await open(page);
    await tenant(page).fill("submitted-a");
    await save(page).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => state.writes.length).toBe(1);
    await expect(save(page)).toBeDisabled();
    if (destination !== "same policy") {
      page.once("dialog", (dialog) => dialog.accept());
      if (destination === "New") await page.getByRole("button", { name: "New policy", exact: true }).click();
      else await row(page, "policy_b").click();
    }
    await tenant(page).fill("later-draft");
    if (destination === "New") await policyId(page).fill("new_policy");
    state.holdBootstrap = true;
    await state.commit(0, { tenantId: "canonical-a" });
    await expect.poll(() => state.reads.length).toBe(1);
    await expect(save(page)).toBeEnabled();
    await expect(tenant(page)).toHaveValue("later-draft");
    await expect(policyId(page)).toHaveValue(destination === "New" ? "new_policy" : destination === "other policy" ? "policy_b" : "policy_a");
    await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("canonical-a");
    state.reads[0].body.policies = state.reads[0].body.policies.map((policy) => policy.policyId === "policy_b" ? { ...policy, tenantId: "refresh-observed" } : policy);
    await state.reads[0].route.fulfill({ json: state.reads[0].body });
    await expect(row(page, "policy_b").locator('[data-label="tenant"]')).toHaveText("refresh-observed");
    await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
    await expect(tenant(page)).toHaveValue("later-draft");
    await expect(policyId(page)).toHaveValue(destination === "New" ? "new_policy" : destination === "other policy" ? "policy_b" : "policy_a");
    expect(state.writes).toHaveLength(1);
  });
}

test("a clean reselected policy adopts its held save before a failed refresh and the next save", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("submitted-a");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  page.once("dialog", (dialog) => dialog.accept());
  await row(page, "policy_b").click();
  await row(page, "policy_a").click();
  await expect(tenant(page)).toHaveValue("default");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  state.holdBootstrap = true;
  await state.commit(0, { tenantId: "canonical-a" });
  await expect.poll(() => state.reads.length).toBe(1);
  await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("canonical-a");
  await expect(tenant(page)).toHaveValue("canonical-a");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  await expect(save(page)).toBeEnabled();
  state.holdBootstrap = false;
  state.failBootstrap = true;
  await state.reads[0].route.fulfill({ status: 503, body: "reporting unavailable" });
  await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
  await expect(tenant(page)).toHaveValue("canonical-a");
  await expect(page.getByRole("button", { name: "Discard changes", exact: true })).toHaveCount(0);
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].request().postDataJSON()).toMatchObject({ policyId: "policy_a", tenantId: "canonical-a", enabled: true });
  await state.commit(1);
  await expect(save(page)).toBeEnabled();
  await expect(tenant(page)).toHaveValue("canonical-a");
});

for (const draftEdit of ["tenant", "threshold"] as const) {
  test(`a dirty reselected policy keeps its ${draftEdit} edit and saved fields through failed metadata and the next PUT`, async ({ page }) => {
    const state = await fixture(page);
    state.policies[0].monthlyBudgetMicros = 10_000_000;
    await open(page);
    const status = page.getByRole("combobox", { name: "status", exact: true });
    const budget = page.getByRole("textbox", { name: "monthly budget ($)", exact: true });
    await page.locator("summary").filter({ hasText: "Grant routing" }).press("Enter");
    const selection = page.getByRole("combobox", { name: "selection", exact: true });
    const stickiness = page.getByRole("combobox", { name: "stickiness", exact: true });
    if (draftEdit === "threshold") await stickiness.selectOption("identity");
    await status.selectOption("disabled");
    await budget.fill("25");
    await save(page).click();
    await expect.poll(() => state.writes.length).toBe(1);
    const submitted = state.writes[0].request().postDataJSON();
    expect(submitted).toMatchObject({ policyId: "policy_a", enabled: false, monthlyBudgetMicros: 25_000_000 });
    if (draftEdit === "threshold") expect(submitted.grantRouting).toMatchObject({ strategy: "priority", stickiness: "identity" });
    page.once("dialog", (dialog) => dialog.accept());
    await row(page, "policy_b").click();
    await row(page, "policy_a").click();
    await expect(status).toHaveValue("active");
    await expect(budget).toHaveValue("10");
    await expect(stickiness).toHaveValue("none");
    if (draftEdit === "threshold") await selection.selectOption("threshold");
    else await tenant(page).fill("later-tenant");
    state.holdBootstrap = true;
    await state.commit(0);
    await expect.poll(() => state.reads.length).toBe(1);
    await expect(status).toHaveValue("disabled");
    await expect(budget).toHaveValue("25");
    const expectedTenant = draftEdit === "tenant" ? "later-tenant" : "default";
    await expect(tenant(page)).toHaveValue(expectedTenant);
    if (draftEdit === "threshold") {
      await expect(selection).toHaveValue("threshold");
      await expect(stickiness).toHaveValue("none");
    }
    await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
    await expect(save(page)).toBeEnabled();
    state.holdBootstrap = false;
    state.failBootstrap = true;
    await state.reads[0].route.fulfill({ status: 503, body: "reporting unavailable" });
    await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
    await save(page).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => state.writes.length).toBe(2);
    expect(state.writes[1].request().method()).toBe("PUT");
    expect(state.writes[1].request().postDataJSON()).toEqual({
      ...submitted, tenantId: expectedTenant,
      grantRouting: draftEdit === "threshold" ? { ...submitted.grantRouting, strategy: "threshold", stickiness: "none" } : submitted.grantRouting,
    });
    await state.commit(1);
    await expect(row(page, "policy_a").locator('[data-label="state"]')).toHaveText("revoked");
    await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText(expectedTenant);
    await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  });
}

test("an unchanged sandbox button keeps its budget through a held save, failed metadata and keyboard Save", async ({ page }) => {
  const state = await fixture(page);
  state.providers.push(...["openai", "openrouter"].map((id) => ({ id, display_name: id, class: "test", service_kind: "model_provider", capabilities: [] })));
  Object.assign(state.policies[0], { tokenRole: "sandbox", monthlyBudgetMicros: 5_000_000, requestCostMicros: 500, providers: ["openai", "openrouter"] });
  await open(page);
  const status = page.getByRole("combobox", { name: "status", exact: true });
  const budget = page.getByRole("textbox", { name: "monthly budget ($)", exact: true });
  await status.selectOption("disabled");
  await budget.fill("25");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  const submitted = state.writes[0].request().postDataJSON();
  expect(submitted).toMatchObject({ enabled: false, monthlyBudgetMicros: 25_000_000 });
  page.once("dialog", (dialog) => dialog.accept());
  await row(page, "policy_b").click();
  await row(page, "policy_a").click();
  await expect(budget).toHaveValue("5");
  await page.getByText("Apply a template", { exact: true }).press("Enter");
  await page.getByRole("button", { name: "sandbox", exact: true }).click();
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  state.holdBootstrap = true;
  await state.commit(0);
  await expect.poll(() => state.reads.length).toBe(1);
  await expect(status).toHaveValue("disabled");
  await expect(budget).toHaveValue("5");
  await expect(page.getByRole("textbox", { name: "role", exact: true })).toHaveValue("sandbox");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
  state.holdBootstrap = false;
  state.failBootstrap = true;
  await state.reads[0].route.fulfill({ status: 503, body: "reporting unavailable" });
  await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].request().method()).toBe("PUT");
  expect(state.writes[1].request().postDataJSON()).toEqual({ ...submitted, monthlyBudgetMicros: 5_000_000 });
  await state.commit(1);
  await expect(row(page, "policy_a").locator('[data-label="state"]')).toHaveText("revoked");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
});

test("a lost save response preserves edit-back through equal reads and the next keyboard Save", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("submitted");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  await tenant(page).fill("default");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  const { allProviders, ...committed } = state.writes[0].request().postDataJSON() as AccessPolicy & { allProviders: boolean };
  expect(allProviders).toBe(true);
  expect(committed.tenantId).toBe("submitted");
  state.policies = [committed, ...state.policies.filter((policy) => policy.policyId !== committed.policyId)];
  await state.writes[0].abort("failed"); // The server committed; only its response was lost.
  await expect(page.locator(".statusBar")).toContainText("policy save failed");
  await expect(save(page)).toBeEnabled();
  for (const tenantId of ["submitted", "default", "submitted"]) {
    state.policies[0] = { ...committed, tenantId, enabled: false, monthlyBudgetMicros: 25_000_000 };
    await focus(page, state);
    await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", `2026-09-01T00:0${state.refreshes}:00.000Z`);
    await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText(tenantId);
    await expect(tenant(page)).toHaveValue("default");
    await expect(page.getByRole("combobox", { name: "status", exact: true })).toHaveValue("disabled");
    await expect(page.getByRole("textbox", { name: "monthly budget ($)", exact: true })).toHaveValue("25");
    await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(tenantId === "default" ? 0 : 1);
  }
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].request().postDataJSON()).toEqual({ ...committed, allProviders: true, tenantId: "default", enabled: false, monthlyBudgetMicros: 25_000_000 });
  state.holdBootstrap = true;
  await state.commit(1);
  await expect.poll(() => state.reads.length).toBe(1);
  await expect(tenant(page)).toHaveValue("default");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  state.reads[0].body.policies = state.reads[0].body.policies.map((policy) => policy.policyId === "policy_a" ? { ...policy, tenantId: "after-ack", monthlyBudgetMicros: 40_000_000 } : policy);
  await state.reads[0].route.fulfill({ json: state.reads[0].body });
  await expect(tenant(page)).toHaveValue("after-ack");
  await expect(page.getByRole("textbox", { name: "monthly budget ($)", exact: true })).toHaveValue("40");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  expect(state.writes).toHaveLength(2);
});

test("typing the original tenant after a server refresh stays unsaved through another refresh and keyboard Save", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("draft");
  state.policies[0] = { ...state.policies[0], tenantId: "server" };
  await focus(page, state);
  await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("server");
  await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:01:00.000Z");
  await expect(tenant(page)).toHaveValue("draft");
  await tenant(page).fill("default");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
  await focus(page, state);
  await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:02:00.000Z");
  await expect(tenant(page)).toHaveValue("default");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].request().postDataJSON()).toMatchObject({ policyId: "policy_a", tenantId: "default" });
  await state.commit(0);
  await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("default");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
});

test("a missing binding stays an edit until its exact row returns or the operator chooses a new draft", async ({ page }) => {
  const state = await fixture(page);
  const original = state.bindings[0];
  state.bindings.push({ ...original, policyId: "policy_a" }); // Same principal, different binding.
  await open(page);
  await page.getByRole("tab", { name: /^Bindings/ }).press("Enter");
  await row(page, "policy_b").press("Enter");
  const priority = page.getByRole("textbox", { name: "priority", exact: true });
  const principal = page.getByRole("textbox", { name: "principal", exact: true });
  const target = page.getByRole("combobox", { name: "policy", exact: true });
  const submit = page.getByRole("button", { name: "Save binding", exact: true });
  const note = page.getByText("This binding is no longer listed.", { exact: false });
  await priority.fill("7");
  state.bindings.shift();
  await focus(page, state);
  await expect(note).toBeVisible();
  await expect(page.getByRole("heading", { name: "Edit binding" })).toBeVisible();
  await expect(page.locator(".tableRow.selected")).toHaveCount(0);
  await expect(principal).toHaveValue(original.principalId);
  await expect(principal).toHaveAttribute("readonly", "");
  await expect(page.getByRole("combobox", { name: "principal type", exact: true })).toBeDisabled();
  await expect(target).toHaveValue(original.policyId);
  await expect(target).toBeDisabled();
  await expect(submit).toBeDisabled();
  await priority.press("Enter");

  state.bindings.push(original);
  await focus(page, state);
  await expect(note).toHaveCount(0);
  await expect(row(page, "policy_b")).toHaveClass(/selected/);
  await expect(priority).toHaveValue("7");
  await expect(submit).toBeEnabled();

  state.bindings.pop();
  await focus(page, state);
  await expect(note).toBeVisible();
  await page.getByRole("button", { name: "New binding", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "New binding" })).toBeVisible();
  await expect(principal).toHaveValue("");
  await expect(target).toBeEnabled();
  await expect(note).toHaveCount(0);
  expect(state.bindingWrites).toEqual([]);
});

test("a new binding keeps its draft when its target disappears and only saves a chosen replacement", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await page.getByRole("tab", { name: /^Bindings/ }).click();
  await page.getByRole("button", { name: "New binding", exact: true }).click();
  const target = page.getByRole("combobox", { name: "policy", exact: true });
  const principal = page.getByRole("textbox", { name: "principal", exact: true });
  const submit = page.getByRole("button", { name: "Save binding", exact: true });
  await principal.fill("ops-team");
  await target.selectOption("policy_b");
  state.policies = [{ ...state.policies[0], enabled: false }];
  await focus(page, state);

  await expect(target.locator("option:checked")).toHaveText("policy_b · unavailable");
  await expect(submit).toBeDisabled();
  await page.getByRole("combobox", { name: "state", exact: true }).selectOption("disabled");
  await expect(submit).toBeDisabled();
  await page.getByRole("combobox", { name: "state", exact: true }).selectOption("enabled");
  await expect(principal).toHaveValue("ops-team");
  await expect(page.getByText("Choose an available policy to save this binding.")).toBeVisible();
  await target.selectOption({ label: "policy_a · disabled" });
  await expect(submit).toBeEnabled();
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.bindings).toEqual([{ policyId: "policy_a", principalType: "group", principalId: "ops-team", enabled: true, priority: 100 }]);
  await expect(row(page, "ops-team").locator('[data-label="state"]')).toHaveText("policy disabled");
});

for (const restored of [false, true]) {
  test("an exact disable reaches the server when the locally unavailable policy is " + (restored ? "restored" : "still missing"), async ({ page }) => {
    const state = await fixture(page);
    const removed = state.policies.pop()!;
    await open(page);
    await page.getByRole("tab", { name: /^Bindings/ }).click();
    const target = page.getByRole("combobox", { name: "policy", exact: true });
    const status = page.getByRole("combobox", { name: "state", exact: true });
    const priority = page.getByRole("textbox", { name: "priority", exact: true });
    const saveBinding = page.getByRole("button", { name: "Save binding", exact: true });
    const savedState = row(page, "maintainers").locator('[data-label="state"]');
    await expect(target.locator("option:checked")).toHaveText("policy_b · unavailable");
    await expect(saveBinding).toBeDisabled();
    // Authority may change after this browser read. Do not refresh the local inventory.
    if (restored) state.policies.push(removed);
    await status.selectOption("disabled");
    await priority.fill("7");
    await expect(saveBinding).toBeDisabled();
    await saveBinding.evaluate((button: HTMLButtonElement) => button.form!.requestSubmit());
    expect(state.bindingWrites).toEqual([]);
    await priority.fill("100");
    await expect(saveBinding).toBeEnabled();
    if (restored) {
      await saveBinding.focus();
      await page.keyboard.press("Enter");
    } else {
      // Even duplicate submits while the response is in flight send one request.
      await saveBinding.evaluate((button: HTMLButtonElement) => { button.form!.requestSubmit(); button.form!.requestSubmit(); });
    }
    const expected = { policyId: "policy_b", principalType: "group", principalId: "maintainers", enabled: false, priority: 100 };
    await expect.poll(() => state.bindingWrites).toEqual([expected]);
    if (restored) {
      await expect(savedState).toHaveText("disabled");
      await expect(target.locator("option:checked")).toHaveText("policy_b");
      await expect(page.locator(".inspector .inlineError")).toHaveCount(0);
    } else {
      await expect(page.locator(".inspector .inlineError")).toContainText("bound policy does not exist");
      await expect(savedState).toHaveText("unavailable");
      await expect(status).toHaveValue("disabled");
      await expect(target.locator("option:checked")).toHaveText("policy_b · unavailable");
    }
    await focus(page, state);
    await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:01:00.000Z");
    expect(state.bindingWrites).toEqual([expected]);
  });
}

test("sibling saves, failures and refreshes preserve the policy draft and its own error", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("policy-draft");
  await page.getByRole("tab", { name: /^Bindings/ }).click();
  await page.getByRole("textbox", { name: "priority", exact: true }).fill("7");
  state.policies[0] = { ...state.policies[0], tenantId: "server-after-binding" };
  await page.getByRole("button", { name: "Save binding", exact: true }).click();
  await expect(row(page, "maintainers").locator('[data-label="priority"]')).toHaveText("7");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  await page.getByRole("tab", { name: /^Policies/ }).click();
  await expect(tenant(page)).toHaveValue("policy-draft");
  state.failBinding = true;
  await page.getByRole("tab", { name: /^Bindings/ }).click();
  await page.getByRole("button", { name: "Save binding", exact: true }).click();
  await expect(page.locator(".inspector .inlineError")).toContainText("binding unavailable");
  await page.getByRole("tab", { name: /^Policies/ }).click();
  await expect(page.locator(".inspector .inlineError")).toHaveCount(0);
  await expect(tenant(page)).toHaveValue("policy-draft");

  state.failBootstrap = true;
  await focus(page, state);
  await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
  state.failBootstrap = false;
  state.policies[0] = { ...state.policies[0], tenantId: "latest-server" };
  state.groups = ["refreshed-group"];
  expect(state.usageReads).toBe(0);
  await page.getByRole("button", { name: "Retry refresh", exact: true }).click();
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  expect(state.usageReads).toBe(1);
  await expect(page.getByRole("button", { name: "Retry refresh", exact: true })).toHaveCount(0);
  await expect(tenant(page)).toHaveValue("policy-draft");
  await page.getByRole("button", { name: "Discard changes", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(tenant(page)).toHaveValue("latest-server");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
});

for (const order of ["write fails first", "refresh finishes first"] as const) {
  test(`an older Retry preserves a later policy failure and draft when ${order}`, async ({ page }) => {
    const state = await fixture(page);
    await open(page);
    state.failBootstrap = true;
    await focus(page, state);
    await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
    state.failBootstrap = false;
    state.holdBootstrap = true;
    await page.clock.setFixedTime(new Date("2026-09-01T00:02:00.000Z"));
    await page.getByRole("button", { name: "Retry refresh", exact: true }).click();
    await expect.poll(() => state.reads.length).toBe(1);
    await tenant(page).fill("submitted-a");
    await save(page).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => state.writes.length).toBe(1);
    await tenant(page).fill("later-draft");
    const rejectWrite = () => state.writes[0].fulfill({ status: 503, json: { error: { message: "policy unavailable" } } });
    if (order === "write fails first") {
      await rejectWrite();
      await expect(save(page)).toBeEnabled();
    }
    state.holdBootstrap = false;
    await state.reads[0].route.fulfill({ json: state.reads[0].body });
    await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:02:00.000Z");
    await expect(page.getByRole("button", { name: "Retry refresh", exact: true })).toHaveCount(0);
    expect(state.usageReads).toBe(1);
    if (order === "refresh finishes first") {
      await expect(page.locator(".statusBar")).toContainText("saving policy");
      await rejectWrite();
    }
    await expect(page.locator(".connectionMeta strong")).toHaveText("Needs attention");
    await expect(page.locator(".statusBar")).toContainText("policy save failed (policy_a):");
    await expect(page.locator(".statusBar")).toContainText("policy unavailable");
    await expect(page.locator(".statusBar")).not.toContainText("reporting unavailable");
    await expect(page.locator(".inspector .inlineError")).toHaveCount(0);
    await expect(tenant(page)).toHaveValue("later-draft");
    await expect(save(page)).toBeEnabled();
    expect(state.writes).toHaveLength(1);
  });
}

for (const outcome of ["connected", "failed"] as const) {
  test(`an unchanged foreground refresh preserves the ${outcome} OAuth callback`, async ({ page }) => {
    await fixture(page);
    await page.goto(`/dashboard/access?oauth=${outcome}&provider=test-provider`);
    await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:00:00.000Z");
    await expect(page.locator(".connectionMeta strong")).toHaveText(outcome === "connected" ? "Connected" : "Needs attention");
    if (outcome === "failed") await expect(page.locator(".statusBar")).toContainText("test-provider OAuth failed");
    else await expect(page.locator(".statusBar")).toHaveCount(0);
  });
}

for (const action of ["Save", "Disable"] as const) {
  for (const order of ["old first", "old last"] as const) {
    test(`${action} retires a pre-commit lazy ledger on ${action === "Save" ? "Usage" : "Home"} with ${order}`, async ({ page }) => {
      const state = await fixture(page);
      state.policies[0].monthlyBudgetMicros = 10_000_000;
      await open(page);
      state.holdBootstrap = true;
      await focus(page, state);
      await expect.poll(() => state.reads.length).toBe(1);
      if (action === "Save") await page.getByRole("textbox", { name: "monthly budget ($)", exact: true }).fill("20");
      await page.getByRole("button", { name: `${action} policy`, exact: true }).click();
      await expect.poll(() => state.writes.length).toBe(1);
      state.holdUsage = true;
      await page.getByRole("button", { name: action === "Save" ? "Usage" : "Dashboard", exact: true }).click();
      if (action === "Save") await openLegacyUsage(page);
      await expect.poll(() => state.ledgers.length).toBe(1);
      expect(state.ledgers[0].body.policies[0]).toMatchObject({ enabled: true, monthlyBudgetMicros: 10_000_000 });
      await page.clock.setFixedTime(new Date("2026-09-01T00:02:00.000Z"));
      await state.commit(0);
      // The existing metadata read is still held: commit must retire the old ledger before waiting.
      await expect.poll(() => state.ledgers.length).toBe(2);
      expect(state.reads).toHaveLength(1);
      expect(state.ledgers[1].body.policies[0]).toMatchObject({ enabled: action === "Save", monthlyBudgetMicros: action === "Save" ? 20_000_000 : 10_000_000 });
      if (order === "old first") {
        await releaseLedger(page, state.ledgers[0]);
        await expect(page.locator(".usageFreshness")).toBeVisible();
        await expect(page.getByText("live ledger", { exact: true })).toHaveCount(0);
      }
      await state.reads[0].route.fulfill({ json: state.reads[0].body });
      await expect.poll(() => state.reads.length).toBe(2);
      state.holdBootstrap = false;
      await state.reads[1].route.fulfill({ json: state.reads[1].body });
      await releaseLedger(page, state.ledgers[1]);
      await expect(page.locator(".usageFreshness")).toHaveCount(0);
      await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:02:00.000Z");
      if (order === "old last") await releaseLedger(page, state.ledgers[0]);
      await expect(page.locator(".usageFreshness")).toHaveCount(0);
      if (action === "Save") {
        await expect(row(page, "policy_a").locator(".budgetUsage > span > small")).toHaveText(/^\$20\.00(?:\s|$)/);
        await expect(row(page, "policy_a").locator('[data-label="health"]')).toHaveText("healthy");
      } else {
        await expect(page.locator(".quotaRow").filter({ has: page.getByText("policy_a", { exact: true }) })).toHaveCount(0);
        await page.getByRole("button", { name: "Usage", exact: true }).click();
        await openLegacyUsage(page);
        await expect(row(page, "policy_a").locator('[data-label="health"]')).toHaveText("revoked");
      }
      expect(state.usageReads).toBe(2);
      expect(state.writes).toHaveLength(1);
    });
  }
}

for (const outcome of ["success", "bootstrap failure"] as const) {
  test(`a policy commit marks an already completed pre-commit snapshot stale through ${outcome}`, async ({ page }) => {
    const state = await fixture(page);
    state.policies[0].monthlyBudgetMicros = 10_000_000;
    await open(page);
    await page.getByRole("textbox", { name: "monthly budget ($)", exact: true }).fill("20");
    await save(page).click();
    await expect.poll(() => state.writes.length).toBe(1);
    await page.getByRole("button", { name: "Usage", exact: true }).click();
    await openLegacyUsage(page);
    await expect(row(page, "policy_a").locator(".budgetUsage > span > small")).toHaveText(/^\$10\.00(?:\s|$)/);
    await expect(page.locator(".usageFreshness")).toHaveCount(0);
    state.holdUsage = true;
    state.holdBootstrap = true;
    await page.clock.setFixedTime(new Date("2026-09-01T00:01:00.000Z"));
    await state.commit(0);
    await expect.poll(() => state.reads.length).toBe(1);
    await expect.poll(() => state.ledgers.length).toBe(1);
    await expect(page.locator(".usageFreshness")).toContainText("Showing last known usage");
    await expect(page.locator(".usageFreshness time")).toHaveAttribute("datetime", "2026-09-01T00:00:00.000Z");
    await expect(row(page, "policy_a").locator(".budgetUsage > span > small")).toHaveText(/^\$10\.00(?:\s|$)/);
    state.holdBootstrap = false;
    if (outcome === "bootstrap failure") {
      await state.reads[0].route.fulfill({ status: 503, body: "reporting unavailable" });
      await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
      await state.ledgers[0].route.fulfill({ status: 503, body: "ledger unavailable" });
      await expect(page.locator(".statusBar")).toContainText("Usage ledger unavailable");
      await expect(page.locator(".usageFreshness")).toContainText("Showing last known usage");
      await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:00:00.000Z");
    } else {
      await state.reads[0].route.fulfill({ json: state.reads[0].body });
      await releaseLedger(page, state.ledgers[0]);
      await expect(row(page, "policy_a").locator(".budgetUsage > span > small")).toHaveText(/^\$20\.00(?:\s|$)/);
      await expect(page.locator(".usageFreshness")).toHaveCount(0);
      await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-09-01T00:01:00.000Z");
    }
    expect(state.usageReads).toBe(2);
    expect(state.writes).toHaveLength(1);
  });
}

test("a rejected policy write keeps the pending ledger read and its successful freshness", async ({ page }) => {
  const state = await fixture(page);
  state.policies[0].monthlyBudgetMicros = 10_000_000;
  await open(page);
  await page.getByRole("textbox", { name: "monthly budget ($)", exact: true }).fill("20");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  state.holdUsage = true;
  await page.getByRole("button", { name: "Usage", exact: true }).click();
  await openLegacyUsage(page);
  await expect.poll(() => state.ledgers.length).toBe(1);
  await state.writes[0].fulfill({ status: 503, body: "policy unavailable" });
  await expect(page.locator(".statusBar")).toContainText("policy save failed");
  await releaseLedger(page, state.ledgers[0]);
  await expect(page.locator(".usageFreshness")).toHaveCount(0);
  await expect(row(page, "policy_a").locator(".budgetUsage > span > small")).toHaveText(/^\$10\.00(?:\s|$)/);
  expect(state.usageReads).toBe(1);
  expect(state.reads).toHaveLength(0);
  expect(state.writes).toHaveLength(1);
});

test("a selected policy deleted by refresh stays visible as missing until explicit New", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("keep-deleted-draft");
  state.policies = state.policies.filter((policy) => policy.policyId !== "policy_a");
  await focus(page, state);
  await expect(page.getByRole("alert")).toContainText("This policy is no longer available. Your draft is preserved.");
  await expect(policyId(page)).toHaveValue("policy_a");
  await expect(policyId(page)).toHaveAttribute("readonly", "");
  await expect(tenant(page)).toHaveValue("keep-deleted-draft");
  await expect(save(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Discard changes", exact: true })).toBeDisabled();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "New policy", exact: true }).click();
  await expect(policyId(page)).toHaveValue("");
  await expect(policyId(page)).not.toHaveAttribute("readonly", "");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(state.writes).toHaveLength(0);
});

test("failed saves retain the draft and retry commits the canonical response", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("retry-draft");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  await state.writes[0].fulfill({ status: 503, json: { error: { message: "policy unavailable" } } });
  await expect(page.locator(".inspector .inlineError")).toContainText("policy unavailable");
  await expect(tenant(page)).toHaveValue("retry-draft");
  await expect(save(page)).toBeEnabled();
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(2);
  state.failBootstrap = true;
  await state.commit(1, { tenantId: "canonical-retry" });
  await expect(tenant(page)).toHaveValue("canonical-retry");
  await expect(page.locator(".inspector .inlineError")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Discard changes", exact: true })).toHaveCount(0);
  await expect(page.locator(".statusBar")).toContainText("saved policy");
  await expect(page.locator(".statusBar")).toContainText("reporting unavailable");
  await expect(save(page)).toBeEnabled();
});

test("a pre-write bootstrap cannot replace the committed policy, and refresh begins a fresh read", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  state.holdBootstrap = true;
  await focus(page, state);
  await expect.poll(() => state.reads.length).toBe(1);
  await tenant(page).fill("new-canonical");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  await state.commit(0);
  await expect(tenant(page)).toHaveValue("new-canonical");
  await state.reads[0].route.fulfill({ json: state.reads[0].body });
  await expect.poll(() => state.reads.length).toBe(2);
  await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("new-canonical");
  await state.reads[1].route.fulfill({ json: state.reads[1].body });
  await expect(tenant(page)).toHaveValue("new-canonical");
  expect(state.writes).toHaveLength(1);
});

test("tenant edit, Disable, then Save preserves both the edit and the disabled state", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("keep-tenant-edit");
  await page.getByRole("button", { name: "Disable policy", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].request().method()).toBe("POST");
  expect(new URL(state.writes[0].request().url()).pathname).toBe("/v1/admin/policies/policy_a/revoke");
  await state.commit(0);
  await expect(page.getByRole("combobox", { name: "status", exact: true })).toHaveValue("disabled");
  await expect(tenant(page)).toHaveValue("keep-tenant-edit");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1].request().postDataJSON()).toMatchObject({ enabled: false, tenantId: "keep-tenant-edit" });
  await state.commit(1);
  await expect(row(page, "policy_a").locator('[data-label="state"]')).toHaveText("revoked");
  await expect(row(page, "policy_a").locator('[data-label="tenant"]')).toHaveText("keep-tenant-edit");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
});

test("returning to the original value during a save stays unsaved after commit and refresh", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await tenant(page).fill("submitted-change");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  await tenant(page).fill("default");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  state.holdBootstrap = true;
  await state.commit(0);
  await expect.poll(() => state.reads.length).toBe(1);
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toBeVisible();
  state.reads[0].body.policies = state.reads[0].body.policies.map((policy) => policy.policyId === "policy_b" ? { ...policy, tenantId: "refresh-observed" } : policy);
  await state.reads[0].route.fulfill({ json: state.reads[0].body });
  await expect(row(page, "policy_b").locator('[data-label="tenant"]')).toHaveText("refresh-observed");
  await expect(tenant(page)).toHaveValue("default");
  await page.getByRole("button", { name: "Discard changes", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(tenant(page)).toHaveValue("submitted-change");
});

test("typing during New policy creation keeps the created identity for the next Save", async ({ page }) => {
  const state = await fixture(page);
  await open(page);
  await page.getByRole("button", { name: "New policy", exact: true }).click();
  await policyId(page).fill("policy_new");
  await page.getByText("Apply a template", { exact: true }).press("Enter");
  await page.getByRole("button", { name: "service", exact: true }).click();
  await tenant(page).fill("submitted-new");
  await save(page).click();
  await expect.poll(() => state.writes.length).toBe(1);
  await tenant(page).fill("later-edit");
  state.holdBootstrap = true;
  await state.commit(0);
  await expect.poll(() => state.reads.length).toBe(1);
  await expect(row(page, "policy_new")).toHaveClass(/selected/);
  await expect(policyId(page)).toHaveAttribute("readonly", "");
  state.reads[0].body.policies = state.reads[0].body.policies.map((policy) => policy.policyId === "policy_b" ? { ...policy, tenantId: "refresh-observed" } : policy);
  await state.reads[0].route.fulfill({ json: state.reads[0].body });
  await expect(row(page, "policy_b").locator('[data-label="tenant"]')).toHaveText("refresh-observed");
  await expect(tenant(page)).toHaveValue("later-edit");
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(2);
  expect(new URL(state.writes[1].request().url()).pathname).toBe("/v1/admin/policies/policy_new");
  expect(state.writes[1].request().postDataJSON()).toMatchObject({ tenantId: "later-edit" });
  state.holdBootstrap = false;
  await state.commit(1);
  await expect(row(page, "policy_new").locator('[data-label="tenant"]')).toHaveText("later-edit");
  await expect(page.locator(".inspector .inlineError")).toHaveCount(0);
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  expect(state.policies.filter((policy) => policy.policyId === "policy_new")).toHaveLength(1);
});

test("demo New drafts survive navigation, deliberate discard, save and keyboard reset", async ({ page }) => {
  await page.route("**/v1/**", (route) => route.fulfill({ status: 503, json: { error: { message: "Demo fixture" } } }));
  await page.goto("/dashboard/access?demo=1");
  const originalId = await policyId(page).inputValue();
  await tenant(page).fill("demo-unsaved");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "New policy", exact: true }).click();
  await expect(policyId(page)).toHaveValue(originalId);
  await expect(tenant(page)).toHaveValue("demo-unsaved");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "New policy", exact: true }).click();
  await policyId(page).fill("demo_policy_draft");
  await tenant(page).fill("demo-saved");
  await page.getByRole("button", { name: "Catalog", exact: true }).click();
  await page.getByRole("button", { name: "Access", exact: true }).click();
  await expect(policyId(page)).toHaveValue("demo_policy_draft");
  await expect(tenant(page)).toHaveValue("demo-saved");
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect(row(page, "demo_policy_draft")).toHaveClass(/selected/);
  await tenant(page).fill("demo-discard");
  await page.getByRole("button", { name: "Discard changes", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(tenant(page)).toHaveValue("demo-saved");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
  await tenant(page).fill("demo-disabled-edit");
  await page.getByRole("button", { name: "Disable policy", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "status", exact: true })).toHaveValue("disabled");
  await expect(tenant(page)).toHaveValue("demo-disabled-edit");
  await save(page).click();
  await expect(row(page, "demo_policy_draft").locator('[data-label="state"]')).toHaveText("revoked");
  await expect(row(page, "demo_policy_draft").locator('[data-label="tenant"]')).toHaveText("demo-disabled-edit");
  await expect(page.getByText("Unsaved policy changes.", { exact: true })).toHaveCount(0);
});

function tenant(page: Page) { return page.getByRole("textbox", { name: "tenant", exact: true }); }
function policyId(page: Page) { return page.getByRole("textbox", { name: "policy id", exact: true }); }
function save(page: Page) { return page.getByRole("button", { name: "Save policy", exact: true }); }
function row(page: Page, id: string) { return page.locator(".tableRow").filter({ has: page.getByText(id, { exact: true }) }); }
async function open(page: Page) { await page.goto("/dashboard/access"); await expect(page.locator(".connectionMeta strong")).toHaveText("Connected"); }
async function focus(page: Page, state: { refreshes: number }) {
  state.refreshes += 1;
  await page.clock.setFixedTime(new Date(Date.UTC(2026, 8, 1, 0, state.refreshes)));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}
async function releaseLedger(page: Page, read: { route: Route; body: unknown }) {
  const response = page.waitForResponse("**/v1/admin/usage");
  await read.route.fulfill({ json: read.body });
  await (await response).finished();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function fixture(page: Page) {
  await page.clock.setFixedTime(new Date("2026-09-01T00:00:00.000Z"));
  const policies: AccessPolicy[] = ["policy_a", "policy_b"].map((policyId) => ({
    policyId, enabled: true, providers: [], tenantId: "default", retainRequestContent: false,
    grantRouting: { strategy: "priority", stickiness: "none", failover: true, staleState: "allow", staleAfterSeconds: 300, switchAtUsedPercent: 90, hysteresisPercent: 10, eligibleGrants: {} },
  }));
  const providers = [{ id: "test-provider", display_name: "Test provider", class: "test", service_kind: "model_provider", capabilities: [] }];
  const usage: UsageSnapshot = { ledger: "ready", summary: { requestCount: 0, successCount: 0, errorCount: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, actualCostMicros: 0 }, providers: [], daily: [], events: [] };
  const state = {
    policies, providers, groups: [] as string[], failBinding: false, failBootstrap: false, holdBootstrap: false, holdUsage: false, refreshes: 0, usageReads: 0,
    bindings: [{ policyId: "policy_b", principalType: "group", principalId: "maintainers", enabled: true, priority: 100 }] as PolicyBinding[],
    bindingWrites: [] as PolicyBinding[],
    writes: [] as Route[], reads: [] as { route: Route; body: AdminBootstrapResponse }[],
    ledgers: [] as { route: Route; body: { policies: AdminUsageRow[]; usage: UsageSnapshot } }[],
    async commit(index: number, overrides: Partial<AccessPolicy> = {}) {
      const request = state.writes[index].request();
      const policy = { ...(request.method() === "POST" ? { ...state.policies.find((item) => item.policyId === new URL(request.url()).pathname.split("/").at(-2)), enabled: false } : request.postDataJSON()), ...overrides } as AccessPolicy & { allProviders?: boolean };
      delete policy.allProviders;
      state.policies = [policy, ...state.policies.filter((item) => item.policyId !== policy.policyId)];
      await state.writes[index].fulfill({ json: policy });
    },
  };
  await page.route("**/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/admin/usage") {
      state.usageReads += 1;
      const body = { policies: state.policies.map((policy) => ({ ...policy, kid: policy.policyId, tenantId: policy.tenantId ?? "default", budget: { configured: policy.monthlyBudgetMicros != null, ledger: "ready", limitMicros: policy.monthlyBudgetMicros, spentMicros: 0, remainingMicros: policy.monthlyBudgetMicros } })), usage };
      if (state.holdUsage) { state.ledgers.push({ route, body: structuredClone(body) }); return; }
      await route.fulfill({ json: body });
      return;
    }
    if (path.startsWith("/v1/admin/policies/") && (route.request().method() === "PUT" || (route.request().method() === "POST" && path.endsWith("/revoke")))) { state.writes.push(route); return; }
    if (route.request().method() === "PUT" && path === "/v1/admin/policy-bindings") {
      const binding = route.request().postDataJSON() as PolicyBinding;
      state.bindingWrites.push(binding);
      if (state.failBinding) { await route.fulfill({ status: 503, json: { error: { message: "binding unavailable" } } }); return; }
      if (!state.policies.some((policy) => policy.policyId === binding.policyId)) { await route.fulfill({ status: 404, json: { error: { code: "unknown_policy", message: "bound policy does not exist" } } }); return; }
      state.bindings = [binding];
      await route.fulfill({ json: binding });
      return;
    }
    const bootstrap: AdminBootstrapResponse = {
      policies: state.policies, bindings: state.bindings, credentials: [], connections: [], users: [], grants: [], rules: [], providers: [], tenants: [],
      overview: { policiesTotal: state.policies.length, policiesActive: state.policies.filter((policy) => policy.enabled).length, tenantsTotal: 1, keysTotal: 0, keysActive: 0, providerCount: providers.length, openaiCompatibleProviders: 0, manifestRoutes: 0, monthlyBudgetMicros: 0, requestCostMicros: 0 },
      fusion: { version: 1, modelId: "clawrouter/fusion", enabled: false, adviserModels: [], aggregatorModel: "", adviserTimeoutMs: 10_000, maxOutputTokens: 100, maxInputChars: 1000, maxProposalChars: 1000, temperature: 0.7 },
    };
    if (path === "/v1/admin/bootstrap") {
      if (state.failBootstrap) { await route.fulfill({ status: 503, body: "reporting unavailable" }); return; }
      if (state.holdBootstrap) { state.reads.push({ route, body: structuredClone(bootstrap) }); return; }
    }
    const responses: Record<string, unknown> = {
      "/v1/providers": { providers }, "/v1/routes": { openaiCompatible: [], manifestProxy: [] },
      "/v1/session": { authenticated: true, auth: "cloudflare_access", role: "admin", email: "admin@example.com", tenantId: "default", groups: state.groups, entitlements: { providers: [] } },
      "/v1/session/usage": { policies: [] }, "/v1/session/credentials": { credentials: [] }, "/v1/admin/bootstrap": bootstrap,
    };
    await route.fulfill({ status: responses[path] ? 200 : 404, json: responses[path] ?? {} });
  });
  return state;
}
