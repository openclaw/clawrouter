import { personalFixtureCatalog } from "./catalog-fixture";
import AxeBuilder from "@axe-core/playwright";
import { fixtureResponses as memberResponses } from "./fixtures/personal-usage";
import { expect, test, type Page } from "@playwright/test";
import type { AccessPolicy, AdminUsageRow, FusionConfig, FusionReadiness, ProviderReadiness, ProviderRow, UsageSnapshot } from "../src/ui-types";
import snapshot from "../../worker/generated/provider-snapshot.json" with { type: "json" };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-07-06T12:00:00.000Z"));
  await page.addInitScript(() => localStorage.setItem("clawrouter-theme", "light"));
});

test("dashboard is WCAG AA clean and visually stable", async ({ page }) => {
  const { responses, providers } = dashboardFixture();
  let selectFontLoaded = false;
  await page.route("**/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/session") {
      // Chromium can retain fallback line metrics inside a native select after a font swap.
      // Mount the authenticated fixture with its final font instead of repainting it later.
      selectFontLoaded = await page.evaluate(async () => (await document.fonts.load('12.5px "Archivo Variable"', "180 days")).length > 0);
    }
    const body = responses[path];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  expect(selectFontLoaded).toBe(true);
  await expect(page.locator(".dashboardStats > div").first().locator("strong")).toHaveText(`8/${providers.length}`);
  await expect(page.locator(".dashboardServiceGrid article strong")).toHaveText(providers.filter(provider => provider.id !== "perplexity").map(provider => provider.display_name));
  await expect(page.locator(".servicePanel").getByText("Perplexity", { exact: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot("dashboard.png", { animations: "disabled", fullPage: true });
  await expectA11yClean(page);
});

test("admin key choices reuse scoped session policies and recover from a partial projection", async ({ page }) => {
  const { responses, session } = dashboardFixture();
  const { policies } = responses["/v1/session/usage"] as { policies: AdminUsageRow[] };
  responses["/v1/session"] = { ...session, entitlements: { ...session.entitlements, policies: [policies[0]] } };
  let quotaReads = 0;
  await page.route("**/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/session/usage") quotaReads++;
    await route.fulfill({ json: responses[path] });
  });
  await page.goto("/");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  const choices = page.locator(".keyCreate select").first().locator("option");
  await expect(choices).toHaveText(["shared_models"]);
  expect(quotaReads).toBe(0);

  // An explicit empty grant set is authoritative, not a missing projection.
  responses["/v1/session"] = { ...session, entitlements: { ...session.entitlements, policies: [] } };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".keyCreate select").first()).toBeDisabled();
  expect(quotaReads).toBe(0);

  responses["/v1/session"] = session;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(choices).toHaveText(["shared_models", "shared_tools"]);
  expect(quotaReads).toBe(1);
});

test("admin personal key refresh keeps independent policy and key verdicts", async ({ page }) => {
  const { responses, session } = dashboardFixture();
  const key = { credentialId: "personal_fixture", name: "Personal laptop", policyId: "shared_models", enabled: true, active: true, principalId: session.email };
  responses["/v1/session/credentials"] = { credentials: [key] };
  let failedPath = "";
  const credentials = Promise.withResolvers<void>();
  const late = Promise.withResolvers<void>();
  const writes: string[] = [];
  await page.route("**/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") writes.push(path);
    if (failedPath === "/v1/admin/bootstrap" && ["/v1/session/credentials", "/v1/session/usage"].includes(path)) await late.promise;
    if (path === failedPath) {
      if (path === "/v1/session/credentials") await credentials.promise;
      return route.fulfill({ status: 503, json: { error: { message: "offline" } } });
    }
    await route.fulfill({ json: responses[path] });
  });
  await page.goto("/");
  const card = page.locator(".myKeysPanel");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  await card.locator(".keyCreate summary").press("Enter");
  await card.locator(".myKeysList summary").press("Enter");
  const create = card.getByRole("button", { name: "Create key" });
  const renew = card.getByRole("button", { name: "Renew" });
  await expect(create).toBeEnabled();
  await expect(renew).toBeEnabled();

  failedPath = "/v1/session/credentials";
  responses["/v1/session"] = { ...session, entitlements: { ...session.entitlements, policies: [] } };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  try {
    await expect(card.getByRole("combobox", { name: "policy", exact: true })).toBeDisabled();
    await expect(create).toBeDisabled();
    await expect(renew).toBeDisabled();
  } finally { credentials.resolve(); }
  await expect(page.locator(".statusBar")).toContainText("personal credentials unavailable");
  await expect(card).toContainText("Last known: 1/1 enabled");
  await expect(card).toContainText("Policy no longer held");
  await expect(create).toBeDisabled();
  await expect(renew).toBeDisabled();
  await expect(card.getByRole("button", { name: "Rename" })).toBeDisabled();

  failedPath = "/v1/session/usage";
  responses["/v1/session"] = session;
  responses["/v1/session/credentials"] = { credentials: [{ ...key, name: "New laptop" }] };
  const retry = card.getByRole("button", { name: "Retry key access" });
  await retry.click();
  await expect(card).toContainText("New laptop");
  await expect(card).toContainText("Your policies couldn’t be refreshed");
  await expect(renew).toBeDisabled();
  failedPath = "";
  await retry.click();
  await expect(renew).toBeEnabled();
  await expect(create).toBeEnabled();
  await expect(card).not.toContainText("fixture_cli");

  failedPath = "/v1/admin/bootstrap";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  try {
    await expect(page.locator(".statusBar")).toContainText("offline");
    await expect(create).toBeDisabled();
    await expect(renew).toBeDisabled();
    await expect(card.getByRole("button", { name: "Rename" })).toBeDisabled();
  } finally { late.resolve(); }
  failedPath = "";
  await retry.click();
  await expect(create).toBeEnabled();
  await expect(renew).toBeEnabled();
  expect(writes).toEqual([]);
});

test("real demo shows the bundled provider inventory and remains WCAG AA clean", async ({ page }) => {
  await openDemo(page);
  const count = snapshot.providers.length;
  await expect(page.locator(".dashboardStats > div").first().locator("strong")).toHaveText(new RegExp(`^\\d+/${count}$`));
  await expectA11yClean(page);
  await page.getByRole("button", { name: "Catalog", exact: true }).click();
  await page.getByRole("button", { name: "Configure providers", exact: true }).click();
  await expect(page.locator(".catalogMeta strong")).toHaveText(`${count} services`);
  await expect.poll(async () => (await page.locator(".mainPane .entityTitle").allTextContents()).sort())
    .toEqual(snapshot.providers.map((provider) => provider.display_name).sort());
});

for (const [name, granted] of [["Anthropic", true], ["Abliteration", false]] as const) {
  test(`demo connection changes update readiness without changing the ${granted ? "grant" : "denial"} for ${name}`, async ({ page }) => {
    await openDemo(page);
    const nav = page.getByRole("navigation", { name: "console" });
    const summary = page.locator(".dashboardAccessSummary");
    const gateway = summary.locator("dd strong").first();
    const personal = summary.locator("dd").last();
    const row = page.locator(".dashboardService").filter({ has: page.getByText(name, { exact: true }) });
    const gatewayCount = Number.parseInt(await gateway.innerText(), 10);
    const usableCount = Number.parseInt(await personal.locator("strong").innerText(), 10);
    const grants = await personal.locator("small").innerText();
    if (granted) await expect(row.locator(".status")).toHaveText("usable");
    else await expect(row).toHaveCount(0);

    for (const enabled of [false, true]) {
      await nav.getByRole("button", { name: "Catalog", exact: true }).click();
      const configure = page.getByRole("button", { name: "Configure providers", exact: true });
      if (await configure.count()) await configure.click();
      await page.getByRole("textbox", { name: "search catalog" }).fill(name);
      await page.locator(".tableRow").filter({ has: page.getByText(name, { exact: true }) }).click();
      await page.getByRole("button", { name: enabled ? "Enable connection" : "Disable connection", exact: true }).click();
      await expect(page.getByRole("button", { name: enabled ? "Disable connection" : "Enable connection", exact: true })).toBeEnabled();
      await nav.getByRole("button", { name: "Dashboard", exact: true }).click();
      await expect(gateway).toHaveText(`${gatewayCount - Number(!enabled)} executable`);
      if (granted) await expect(row.locator(".status")).toHaveText(enabled ? "usable" : "disabled");
      else await expect(row).toHaveCount(0);
      if (granted && !enabled) await expect(row).toContainText("Provider connection is disabled by an administrator.");
      await expect(personal.locator("strong")).toHaveText(`${usableCount - Number(granted && !enabled)} usable`);
      await expect(personal.locator("small")).toHaveText(grants);
    }
  });
}

test("catalog readiness does not grant the administrator a usable service", async ({ page }) => {
  const { responses, session } = dashboardFixture();
  const access = session.entitlements.providers.find((provider) => provider.provider === "anthropic")!;
  access.readiness = { ...access.readiness, executable: false, status: "unavailable", verified: false, reasons: ["No eligible route under this policy."] };
  await page.route("**/v1/**", async (route) => {
    const body = responses[new URL(route.request().url()).pathname];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  const panel = page.locator(".servicePanel");
  const anthropic = panel.locator("article").filter({ has: page.getByText("Anthropic", { exact: true }) });
  await expect(anthropic.locator(".status")).toHaveText("unavailable");
  await expect(panel.getByText("8 executable", { exact: true })).toBeVisible();
  await expect(panel.getByText("6 usable", { exact: true })).toBeVisible();
  await expect(panel.getByText("of 10 granted", { exact: true })).toBeVisible();
  const denied = panel.locator("article").filter({ has: page.getByText("Perplexity", { exact: true }) });
  await expect(denied).toHaveCount(0);
  await expect(page.locator(".dashboardAccessSummary dd small").first()).toHaveText("3 blocked");
  await page.getByRole("switch", { name: "Dark mode", checked: false }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const a11y = await new AxeBuilder({ page }).include(".servicePanel").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(a11y.violations).toEqual([]);
});

test("gateway counts stay unknown during a held or failed bootstrap, never borrowing personal readiness", async ({ page }) => {
  const { responses, readiness, session } = dashboardFixture();
  let failBootstrap = false;
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/admin/bootstrap" && failBootstrap) {
      await hold;
      await route.fulfill({ status: 503, body: "catalog readiness unavailable" });
      return;
    }
    const body = responses[path];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  const coverage = page.locator(".dashboardStats > div").filter({ hasText: "Catalog readiness" });
  const blocked = page.locator(".dashboardAccessSummary dd").first();
  const panel = page.locator(".servicePanel");
  await expect(coverage.locator("strong")).toHaveText("8/11");
  await expect(blocked.locator("small")).toHaveText("3 blocked");
  // The next session read observes one eligible route; gateway configuration has not changed.
  for (const access of session.entitlements.providers) {
    access.allowed = access.provider === "anthropic";
    if (!access.allowed) {
      access.policies = [];
      access.readiness = { ...access.readiness, executable: false, verified: false, status: "unavailable" };
    }
  }
  failBootstrap = true;
  const pending = page.waitForRequest("**/v1/admin/bootstrap");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await pending;
  try {
    await expect(panel.getByText("of 1 granted", { exact: true })).toBeVisible();
    await expect(panel.getByText("1 usable", { exact: true })).toBeVisible();
    await expect(coverage.locator("strong")).toHaveText("—");
    await expect(panel.getByText("Unknown", { exact: true })).toBeVisible();
    await expect(blocked).toHaveText("Unknown");
  } finally {
    release();
  }
  await expect(page.locator(".statusBar")).toContainText("catalog readiness unavailable");
  await expect(coverage.locator("strong")).toHaveText("—");
  await expect(blocked).toHaveText("Unknown");
  // Missing from the next gateway inventory does not mean blocked or personally executable.
  readiness.splice(readiness.findIndex((item) => item.id === "anthropic"), 1);
  failBootstrap = false;
  await page.getByRole("button", { name: "Retry refresh" }).click();
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  await expect(coverage.locator("strong")).toHaveText("7/11");
  await expect(coverage.locator("small")).toContainText("1 unknown");
  await expect(blocked.locator("small")).toHaveText("3 blocked");
  await expect(panel.getByText("1 usable", { exact: true })).toBeVisible();
});

test("members see only their granted services, not gateway coverage", async ({ page }) => {
  const { responses, session } = dashboardFixture();
  session.role = "user";
  responses["/v1/session/usage"] = memberResponses["/v1/session/usage"];
  await page.route("**/v1/**", async (route) => {
    const body = responses[new URL(route.request().url()).pathname];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/");
  const panel = page.locator(".servicePanel");
  await expect(panel.getByRole("heading", { name: "Granted services" })).toBeVisible();
  await expect(panel.getByText("7 of 10 usable", { exact: true })).toBeVisible();
  await expect(panel.getByText("Perplexity", { exact: true })).toHaveCount(0);
  await expect(panel.getByText("Catalog readiness", { exact: true })).toHaveCount(0);

  session.entitlements.providers = [];
  await page.reload();
  await expect(panel.getByText("No services assigned", { exact: true })).toBeVisible();
  responses["/v1/session"] = { ...session, entitlements: { providers: [] } };
  await page.reload();
  await expect(panel.getByText("Service access unavailable", { exact: true })).toBeVisible();
  await expect(panel.getByText("No services assigned", { exact: true })).toHaveCount(0);
});

test("Other providers distinguishes missing price coverage from known zero and unpriced calls", async ({ page }) => {
  const { responses } = dashboardFixture();
  const usage = (responses["/v1/admin/usage"] as { usage: UsageSnapshot }).usage;
  await page.route("**/v1/**", route => {
    const body = responses[new URL(route.request().url()).pathname];
    return route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  for (const [counts, micros, dashboard, details] of [
    [[undefined, undefined, undefined], 0, "$0.00 accounted; coverage unknown", "$0.00 accounted; coverage unknown"],
    [[undefined, 0, 0], 0, "$0.00 accounted; coverage unknown", "$0.00"],
    [[0, 1, undefined], 250000, "$0.25 accounted; at least 1 unpriced", "$0.25 accounted; at least 1 unpriced"],
    [[0, 0, 0], 0, "$0.00", "$0.00"],
    [[2, 2, 2], 0, "Price unavailable", "Price unavailable"],
    [[0, 0, 2], 250000, "$0.25 accounted; 2 unpriced", "$0.25 accounted; 2 unpriced"],
  ] as const) {
    usage.providers = ["openai", "anthropic", "mistral", "tavily", "replicate", "firecrawl", "xai"].map((provider, i) => {
      const unpriced = i === 0 ? undefined : i < 4 ? 0 : counts[i - 4];
      return { provider, requestCount: 2, errorCount: 0, successCount: 2, totalTokens: 8, actualCostMicros: i === 0 || i === 5 ? micros : 0, ...(unpriced === undefined ? {} : { unpricedRequestCount: unpriced }) };
    });
    await page.goto("/");
    const table = page.getByRole("table", { name: "Requests by provider" });
    const other = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Other providers/ }) }).getByRole("cell").last();
    const spendFor = (name: string) => table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(name) }) }).getByRole("cell").last();
    const namedUnknown = (micros ? "$0.25" : "$0.00") + " accounted; coverage unknown";
    await expect(spendFor("OpenAI")).toHaveAccessibleName(namedUnknown);
    await expect(spendFor("OpenAI")).toHaveText(namedUnknown);
    await expect(spendFor("Anthropic")).toHaveText("$0.00");
    await expect(other).toHaveText(dashboard);
    await page.getByRole("navigation", { name: "console" }).getByRole("button", { name: "Usage", exact: true }).press("Enter");
    await page.getByText("Authoritative allowances and legacy diagnostics", { exact: true }).press("Enter");
    await expect(spendFor("OpenAI")).toHaveAccessibleName(namedUnknown);
    await expect(spendFor("OpenAI")).toHaveText(namedUnknown);
    await expect(spendFor("Anthropic")).toHaveText("$0.00");
    await expect(other).toHaveText(details);
    if (counts.slice(1).some(count => count === undefined)) await expect(other).toHaveAttribute("title", /coverage unavailable/);
  }
});

test("admin dashboard distinguishes unavailable prices from mixed and fully priced spend", async ({ page }) => {
  const summary = { requestCount: 2, successCount: 2, errorCount: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, actualCostMicros: 0, unpricedRequestCount: 2 };
  const provider = { ...summary, provider: "openai" };
  const responses: Record<string, unknown> = {
    ...fusionFixture().responses,
    "/v1/providers": { providers: [] },
    "/v1/routes": { openaiCompatible: [], manifestProxy: [] },
    "/v1/session": { authenticated: true, auth: "cloudflare_access", role: "admin", email: "admin@example.com", entitlements: { providers: [] } },
    "/v1/session/credentials": { credentials: [] },
    "/v1/admin/usage": { policies: [], usage: { ledger: "ready", summary, providers: [provider], daily: [], events: [] } },
  };
  await page.route("**/v1/**", async (route) => {
    const body = responses[new URL(route.request().url()).pathname];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  const spend = page.locator(".dashboardStats > div").filter({ has: page.getByText("accounted spend", { exact: true }) });
  for (const [unpriced, cost, label, value] of [
    [2, 0, "accounted spend", "Price unavailable"],
    [1, 1_000_000, "accounted spend", "$1.00 accounted; 1 unpriced"],
    [0, 1_000_000, "accounted spend", "$1.00"],
    [0, 0, "accounted spend", "$0.00"],
  ] as const) {
    summary.unpricedRequestCount = unpriced;
    summary.actualCostMicros = cost;
    Object.assign(provider, summary);
    await page.goto("/");
    await expect(spend.locator("span")).toHaveText(label);
    await expect(spend.locator("strong")).toHaveText(value);
    await expect(spend.locator("small")).toContainText("Last 30 days · May include estimates");
    const table = page.getByRole("table", { name: "Requests by provider" });
    await expect(table.getByRole("columnheader")).toHaveText(["Provider", "Requests", "Accounted spend (USD)"]);
    const providerRow = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /openai/i }) });
    await expect(providerRow.getByRole("cell").last()).toHaveText(value);
    await expect(providerRow.getByRole("cell").last()).toHaveAttribute("title", /May include estimates/);
    await expect(page.getByText("Spend may include estimates", { exact: true })).toBeVisible();
  }
});

test("provider distribution retains long identities and Other providers across Dashboard and Usage", async ({ page }) => {
  const { responses } = dashboardFixture();
  const longName = "research-inference-service-with-a-long-provider-identifier";
  const totals = { requestCount: 10, successCount: 8, errorCount: 2, totalTokens: 200, actualCostMicros: 250_000, unpricedRequestCount: 1 };
  const usage = (responses["/v1/admin/usage"] as { usage: UsageSnapshot }).usage;
  usage.providers = [longName, "anthropic", "tavily", "openai", "replicate", "mistral", "xai"].map(provider => ({ provider, ...totals }));
  await page.route("**/v1/**", route => {
    const body = responses[new URL(route.request().url()).pathname];
    return route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/");
  const table = page.getByRole("table", { name: "Requests by provider" });
  for (const otherCount of [3, 2]) {
    if (otherCount === 2) {
      await page.getByRole("navigation", { name: "console" }).getByRole("button", { name: "Usage", exact: true }).press("Enter");
      await page.getByText("Authoritative allowances and legacy diagnostics", { exact: true }).press("Enter");
    }
    const name = table.getByRole("rowheader", { name: new RegExp(longName) });
    await expect(name).toContainText("200 tokens");
    const other = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Other providers/ }) });
    await expect(other.getByRole("img", { name: (10 * otherCount) + " requests, " + (2 * otherCount) + " errors" })).toBeVisible();
    await expect(other.getByRole("cell").first()).toContainText("80% success");
    await expect(other.getByRole("cell").last()).toHaveText("$" + (0.25 * otherCount).toFixed(2) + " accounted; " + otherCount + " unpriced");
    await expect.poll(() => table.evaluate(el => el.scrollWidth <= el.clientWidth && [...el.querySelectorAll("th, td, strong")].every(cell => cell.scrollWidth <= cell.clientWidth + 1))).toBe(true);
  }
});

test("provider rows show exact errors even when success rounds to 100 percent", async ({ page }) => {
  const { responses } = dashboardFixture();
  const usage = (responses["/v1/admin/usage"] as { usage: UsageSnapshot }).usage;
  usage.providers = ["openai", "anthropic", "mistral", "tavily", "replicate", "firecrawl", "xai"].map((provider, index) => {
    const errorCount = [1, 2, 0, 3, 1, 2, 0][index];
    return { provider, requestCount: 400, successCount: 400 - errorCount, errorCount, totalTokens: 20, actualCostMicros: 0 };
  });
  await page.route("**/v1/**", route => {
    const body = responses[new URL(route.request().url()).pathname];
    return route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/");
  const table = page.getByRole("table", { name: "Requests by provider" });
  for (const surface of ["Dashboard", "Usage"]) {
    if (surface === "Usage") {
      await page.getByRole("navigation", { name: "console" }).getByRole("button", { name: "Usage", exact: true }).press("Enter");
      await page.getByText("Authoritative allowances and legacy diagnostics", { exact: true }).press("Enter");
    }
    for (const [name, errors] of [["OpenAI", 1], ["Anthropic", 2], ["Mistral", 0], ["Other providers", surface === "Usage" ? 2 : 3]] as const) {
      const cell = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(name) }) }).getByRole("cell").first();
      await expect(cell).toContainText(errors === 1 ? /1 error\b/ : errors + " errors");
      if (errors) await expect(cell).not.toContainText("100% success");
      else await expect(cell).toContainText("100% success");
    }
  }
});

test("a pending provider distribution does not show an empty result before the ledger answers", async ({ page }) => {
  const { responses } = dashboardFixture();
  (responses["/v1/admin/usage"] as { usage: UsageSnapshot }).usage.providers = [];
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/admin/usage") await hold;
    const body = responses[path];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/");
  const panel = page.locator(".dashboardProviderPanel");
  try {
    await expect(panel.getByText("Provider usage unavailable.", { exact: true })).toBeVisible();
    await expect(panel.getByText("No provider activity", { exact: true })).toHaveCount(0);
  } finally { release(); }
  await expect(panel.getByText("No provider activity", { exact: true })).toBeVisible();
  await expect(panel.getByRole("table")).toHaveCount(0);
});

test("a provider without a cap still explains the other budget scopes", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Catalog", exact: true }).click();
  await page.locator(".tableRow").filter({ has: page.getByText("OpenAI", { exact: true }) }).click();
  await page.getByRole("button", { name: "Configure providers" }).click();
  const budget = page.locator(".providerBudgetEditor");
  await expect(budget).toContainText("No cap at this scope");
  await expect(budget).toContainText("Provider-wide · UTC calendar month · Used includes reservations");
  await expect(budget).toContainText("Other policy or provider limits still apply");
});

test("Fusion presets preserve the panel and single readiness accounts for one call", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Access", exact: true }).click();
  await page.getByRole("tab", { name: /Fusion/ }).click();
  const models = page.getByRole("textbox", { name: "adviser models · one per line, maximum four" });
  const original = await models.inputValue();
  await page.getByRole("button", { name: /^Single/ }).click();
  await expect(page.getByRole("button", { name: /^Single/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fusionAdvisers")).toHaveCount(0);
  await expect(models).toHaveValue(original);
  await page.getByRole("button", { name: "Check readiness" }).click();
  await expect(page.getByRole("region", { name: "Fusion readiness" })).toContainText("1 maximum calls");
  await models.fill("");
  await expect(page.getByRole("button", { name: "Save fusion model" })).toBeEnabled();
  await page.getByRole("button", { name: /^Panel/ }).click();
  await expect(page.getByRole("button", { name: "Save fusion model" })).toBeDisabled();
  await expect(page.getByText("Readiness pending", { exact: true })).toBeVisible();
  await models.fill(original);
  await expect(page.locator(".fusionAdvisers strong")).not.toHaveText(["No advisers"]);
  await expectA11yClean(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await expectA11yClean(page);
});

test("Fusion keeps adviser lines while typing and submits only the reviewed models", async ({ page }) => {
  const first = "local/qwen3:8b", second = "openai/gpt-4.1-mini";
  const { fusion, policy, responses } = fusionFixture([first]);
  const previews: string[][] = [], saves: string[][] = [];
  await page.route("**/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === "/v1/admin/fusion/preview") previews.push(request.postDataJSON().config.adviserModels);
    if (path === "/v1/admin/fusion" && request.method() === "PUT") {
      fusion.adviserModels = request.postDataJSON().adviserModels;
      saves.push(fusion.adviserModels);
      return route.fulfill({ json: fusion });
    }
    const body = responses[path];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/dashboard/access?resource=fusion");
  await expect(page.getByRole("combobox", { name: "readiness policy" })).toHaveValue(policy.policyId);
  const field = page.getByRole("textbox", { name: /^adviser models/ });
  const save = page.getByRole("button", { name: "Save fusion model" });
  const check = page.getByRole("button", { name: "Check readiness" });
  await field.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await field.press("Enter");
  await expect(field).toHaveValue(first + "\n");
  await expect(page.locator(".fusionAdvisers strong")).toHaveText([first]);
  await field.pressSequentially(second);
  await expect(page.locator(".fusionAdvisers strong")).toHaveText([first, second]);

  const overLimit = [first, second, "fixture/three", "fixture/four", "fixture/five"].join("\n");
  await field.fill(overLimit);
  await expect(field).toHaveValue(overLimit);
  await expect(field).toHaveAccessibleDescription(/Remove adviser models/);
  await expect(check).toBeDisabled();
  await expect(save).toBeDisabled();
  expect(previews).toEqual([]);

  // Legacy comma-separated pastes, blank lines, and duplicates stay editable.
  const draft = " " + first + ", " + second + "\n\n" + first + "\n";
  await field.fill(draft);
  await check.press("Enter");
  await expect(page.getByRole("region", { name: "Fusion readiness" })).toBeVisible();
  await expect(field).toHaveValue(draft);
  await save.press("Enter");
  await expect(field).toHaveValue([first, second].join("\n"));
  expect(previews).toEqual([[first, second], [first, second]]);
  expect(saves).toEqual([[first, second]]);
});

test("Fusion preflight is WCAG AA clean and visually stable", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Access", exact: true }).click();
  await page.getByRole("tab", { name: /Fusion/ }).click();
  await page.getByRole("button", { name: "Check readiness" }).click();
  await expect(page.getByRole("region", { name: "Fusion readiness" })).toBeVisible();
  // macOS text rasterization can vary by a handful of pixels with the pinned browser.
  await expect(page).toHaveScreenshot("fusion-readiness.png", { animations: "disabled", fullPage: true, maxDiffPixels: process.platform === "darwin" ? 10 : 0 });
  await expectA11yClean(page);
});

for (const adviserCount of [0, 4]) {
  test(`Fusion adviser list reflows with ${adviserCount} advisers`, async ({ page }) => {
    await openDemo(page);
    await page.getByRole("button", { name: "Access", exact: true }).click();
    await page.getByRole("tab", { name: /Fusion/ }).click();
    const advisers = ["local/adviser-one", "local/adviser-two", "local/adviser-three", "local/adviser-four"].slice(0, adviserCount);
    await page.getByRole("textbox", { name: "adviser models · one per line, maximum four" }).fill(advisers.join("\n"));
    await expect(page.locator(".fusionAdvisers strong")).toHaveText(advisers.length ? advisers : ["No advisers"]);
    const fits = () => page.locator(".fusionAdvisers").evaluate(list => list.scrollWidth <= list.clientWidth && list.getBoundingClientRect().right <= innerWidth);
    expect(await fits()).toBe(true);
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await fits()).toBe(true);
  });
}

test("Fusion distinguishes unavailable request prices from an explicit zero tariff", async ({ page }) => {
  const { policy, fusion, call, responses } = fusionFixture();
  await page.route("**/v1/**", async (route) => {
    const body = responses[new URL(route.request().url()).pathname];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  await page.goto("/dashboard/access");
  await page.getByRole("tab", { name: /Fusion/ }).click();
  await expect(page.getByRole("combobox", { name: "readiness policy", exact: true })).toHaveValue(policy.policyId);
  await expect(page.getByRole("combobox", { name: "final synthesizer", exact: true })).toHaveValue(fusion.aggregatorModel);
  const checkReadiness = page.getByRole("button", { name: "Check readiness" });
  await expect(checkReadiness).toBeEnabled();
  const panel = page.getByRole("region", { name: "Fusion readiness" });
  for (const [basis, label] of [["unpriced_request", "Price unavailable"], ["policy_fixed", "$0.00"]] as const) {
    call.estimateBasis = basis;
    await checkReadiness.click();
    await expect(panel.locator(".fusionReadinessCalls b")).toHaveText(label);
    await expect(panel.locator(".fusionReadinessEstimate strong")).toHaveText(label);
  }
});

for (const action of ["preview", "save"] as const) {
  test(`Fusion ${action} failures show readable errors and preserve the draft without replay`, async ({ page }) => {
    const { policy, fusion, responses } = fusionFixture(["openai/gpt-4.1-mini"]);
    const writes: Array<{ path: string; method: string; body: unknown }> = [];
    const failurePath = action === "preview" ? "/v1/admin/fusion/preview" : "/v1/admin/fusion";
    const status = action === "preview" ? 409 : 503;
    const message = action === "preview" ? "The saved policy is ready for review." : "A connected profile is already saved.";
    await page.route("**/v1/**", async (route) => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() !== "GET") writes.push({ path, method: request.method(), body: request.postDataJSON() });
      if (path === failurePath) {
        await route.fulfill({ status, json: { error: { code: "fusion_fixture_rejected", message } } });
        return;
      }
      const body = responses[path];
      await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
    });
    await page.goto("/dashboard/access?resource=fusion");
    const panel = page.locator(".fusionInspector");
    await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
    await expect(panel.getByRole("combobox", { name: "readiness policy", exact: true })).toHaveValue(policy.policyId);
    const temperature = panel.getByRole("spinbutton", { name: "adviser temperature", exact: true });
    await temperature.fill("0.4");
    const draft = { ...fusion, temperature: 0.4 };
    const button = panel.getByRole("button", { name: action === "preview" ? "Check readiness" : "Save fusion model", exact: true });
    await expect(button).toBeEnabled();
    await button.click();
    const expectedMessage = `Request failed (${status}): ${message}`;
    await expect(panel.getByRole("alert")).toHaveText(expectedMessage);
    await expect(page.locator(".connectionMeta strong")).toHaveText("Needs attention");
    await expect(page.locator(".statusBar-error")).toContainText(expectedMessage);
    await expect(button).toBeEnabled();
    await expect(temperature).toHaveValue("0.4");
    await expect(panel.getByRole("combobox", { name: "final synthesizer", exact: true })).toHaveValue(draft.aggregatorModel);
    await expect(panel.getByRole("textbox", { name: "adviser models · one per line, maximum four", exact: true })).toHaveValue(draft.adviserModels.join("\n"));
    // A later local edit remains possible without replaying the rejected request.
    await temperature.fill("0.6");
    await expect(temperature).toHaveValue("0.6");
    expect(writes).toEqual([
      { path: "/v1/admin/fusion/preview", method: "POST", body: { policyId: policy.policyId, config: draft } },
      ...(action === "save" ? [{ path: "/v1/admin/fusion", method: "PUT", body: draft }] : []),
    ]);
  });
}

test("keyboard focus remains visible", async ({ page }) => {
  await openDemo(page);
  await page.keyboard.press("Tab");
  const focused = page.locator(":focus-visible");
  await expect(focused).toBeVisible();
  const outline = await focused.evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).not.toBe("none");
});

test("OpenAI grants explain the API-key path without offering unsupported browser Connect", async ({ page }) => {
  await page.goto("/dashboard/access?demo=1&resource=upstream");
  await page.getByRole("button", { name: "New grant", exact: true }).click();
  await page.getByRole("combobox", { name: "provider", exact: true }).selectOption("openai");
  await expect(page.getByRole("button", { name: "Connect with provider" })).toHaveCount(0);
  await expect(page.getByText("OpenAI subscription Connect is unavailable in the bundled provider.")).toBeVisible();
  await expect(page.getByRole("link", { name: "OpenAI setup and subscription limits" })).toHaveAttribute("href", "https://github.com/openclaw/clawrouter/blob/main/docs/openai-subscriptions.md");
  await expect(page.getByRole("combobox", { name: "kind", exact: true })).toHaveValue("api_key");
  await expect(page.getByLabel("API key", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save grant" })).toBeEnabled();
  await page.getByRole("combobox", { name: "kind", exact: true }).selectOption("subscription");
  await expect(page.getByRole("button", { name: "Connect with provider" })).toHaveCount(0);
  await expect(page.getByText("OpenAI subscription Connect is unavailable in the bundled provider.")).toBeVisible();
  await page.getByRole("combobox", { name: "provider", exact: true }).selectOption("anthropic");
  await expect(page.getByText("OpenAI subscription Connect is unavailable in the bundled provider.")).toHaveCount(0);
});

test("self-service keys reveal browser-generated material once and can be revoked", async ({ page }) => {
  await openDemo(page);
  const card = page.locator(".myKeysPanel");
  await page.locator(".keyCreate summary").press("Enter");
  await card.getByRole("button", { name: "Create key" }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(card.getByText("stored nowhere else")).toBeVisible();
  await expect(card.locator(".issuedKey code")).toHaveText(/^clawrouter-live-key_[0-9a-f]{16}-[0-9a-f]{48}$/);
  await expect(card.getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(card.locator(".myKeysList article")).toHaveCount(1);
  await page.locator(".myKeysList summary").press("Enter");
  await card.getByRole("button", { name: "Revoke" }).click();
  await expect(card.locator(".myKeysList article")).toHaveCount(0);
  await card.getByRole("checkbox", { name: "Show revoked" }).check();
  await expect(card.locator(".myKeysList article")).toContainText("revoked");
  await expect(card.locator(".issuedKey code")).toHaveCount(0);
});

async function openDemo(page: Page) {
  await page.goto("/?demo=1");
  await expect(page.locator(".appShell")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

// Intentionally independent of the bundled manifests and product demo. Provider
// additions should change semantic inventory checks, not these layout fixtures.
function dashboardFixture() {
  const providers: ProviderRow[] = [
    ["anthropic", "Anthropic", "llm"], ["aws-bedrock", "AWS Bedrock", "llm"],
    ["azure-openai", "Azure OpenAI", "llm"], ["firecrawl", "Firecrawl", "web_scrape"],
    ["google-gemini", "Google Gemini", "llm"], ["mistral", "Mistral", "llm"],
    ["openai", "OpenAI", "llm"], ["perplexity", "Perplexity", "llm"],
    ["replicate", "Replicate", "media"], ["tavily", "Tavily", "web_search"], ["xai", "xAI", "llm"],
  ].map(([id, display_name, service_kind]) => ({ id, display_name, service_kind, class: "api_key", capabilities: [] }));
  const readiness: ProviderReadiness[] = providers.map((provider) => {
    const disabled = ["aws-bedrock", "mistral"].includes(provider.id);
    const missing = provider.id === "azure-openai";
    return {
      id: provider.id, displayName: provider.display_name, class: provider.class, serviceKind: provider.service_kind,
      requiredConfig: [], optionalConfig: [], missingConfig: missing ? ["AZURE_OPENAI_ENDPOINT"] : [],
      configPresent: !missing, connectionEnabled: !disabled, oauthGrantRequired: false, oauthGrantCount: 0,
      upstreamGrantCount: 0, openaiCompatible: false, manifestRoutes: 1, modelCount: 0,
      executable: !disabled && !missing, verified: !disabled && !missing,
      lastCheckedAt: "2026-07-06T11:59:15.000Z", latencyMs: 184,
      status: disabled ? "disabled" : missing ? "missing_config" : "verified",
      reasons: disabled ? ["Provider connection is disabled by an administrator."] : missing ? ["Provider config is not present in the runtime environment."] : [],
    };
  });
  const { policy: defaults, fusion } = fusionFixture();
  const policies: AccessPolicy[] = [
    { ...defaults, policyId: "shared_models", tenantId: "example", providers: providers.filter((provider) => provider.service_kind === "llm").map((provider) => provider.id), monthlyBudgetMicros: 250_000_000 },
    { ...defaults, policyId: "shared_tools", tenantId: "example", providers: ["firecrawl", "replicate", "tavily"], monthlyBudgetMicros: 75_000_000 },
  ];
  const rows: AdminUsageRow[] = policies.map((policy, index) => ({
    policyId: policy.policyId, kid: policy.policyId, tenantId: "example", enabled: true, providers: policy.providers,
    monthlyBudgetMicros: policy.monthlyBudgetMicros, budgetScope: "policy",
    budget: { configured: true, ledger: "ready", limitMicros: policy.monthlyBudgetMicros, spentMicros: index ? 70_000_000 : 50_000_000, remainingMicros: index ? 5_000_000 : 200_000_000 },
  }));
  const usage: UsageSnapshot = {
    ledger: "ready", events: [],
    summary: { requestCount: 120, successCount: 116, errorCount: 4, inputTokens: 90_000, outputTokens: 30_000, totalTokens: 120_000, actualCostMicros: 8_400_000 },
    // This current-ledger fixture has complete price coverage. Missing wire fields are exercised separately.
    providers: [
      { provider: "openai", requestCount: 80, successCount: 78, errorCount: 2, totalTokens: 90_000, actualCostMicros: 5_600_000, unpricedRequestCount: 0 },
      { provider: "anthropic", requestCount: 40, successCount: 38, errorCount: 2, totalTokens: 30_000, actualCostMicros: 2_800_000, unpricedRequestCount: 0 },
    ],
    daily: Array.from({ length: 30 }, (_, index) => [2, 4, 3, 5, 4, 6][index % 6]).map((requestCount, index) => ({
      dayStartMs: Date.UTC(2026, 5, index + 7), requestCount, successCount: requestCount - (index < 4 ? 1 : 0),
      errorCount: index < 4 ? 1 : 0, totalTokens: requestCount * 1000, actualCostMicros: requestCount * 70_000,
    })),
  };
  const credentials = [{ credentialId: "fixture_cli", policyId: "shared_models", enabled: true, active: true, principalId: "member@example.com" }];
  const routes = { openaiCompatible: [], manifestProxy: providers.map((provider) => ({ provider: provider.id, endpoint: "fixture", route: `/v1/proxy/${provider.id}/fixture`, methods: ["POST"] })) };
  const session = {
    authenticated: true, auth: "cloudflare_access", role: "admin", email: "admin@example.com", tenantId: "example",
    entitlements: {
      providers: readiness.map((provider) => ({ provider: provider.id, displayName: provider.displayName, serviceKind: provider.serviceKind, allowed: provider.id !== "perplexity", policies: policies.filter((policy) => policy.providers.includes(provider.id)).map((policy) => policy.policyId), readiness: provider })),
      get catalog() { return personalFixtureCatalog("admin@example.com", this.providers, routes); },
    },
  };
  const responses: Record<string, unknown> = {
    "/v1/providers": { providers },
    "/v1/routes": routes,
    "/v1/session": session, "/v1/session/credentials": { credentials: [] }, "/v1/session/usage": { policies: rows },
    "/v1/admin/usage": { policies: rows, usage },
    "/v1/admin/bootstrap": {
      policies, credentials, fusion: { ...fusion, enabled: false }, bindings: [], grants: [], rules: [], providers: readiness,
      connections: readiness.map((provider) => ({ providerId: provider.id, enabled: provider.connectionEnabled })),
      users: [{ email: "admin@example.com", role: "admin", tenantId: "example", enabled: true, groups: [], contentRetentionDisabled: false }, { email: "member@example.com", role: "user", tenantId: "example", enabled: true, groups: [], contentRetentionDisabled: false }],
      tenants: [{ tenantId: "example", keys: 1, activeKeys: 1, providers: providers.map((provider) => provider.id), monthlyBudgetMicros: 325_000_000, requestCostMicros: 0 }],
      overview: { policiesActive: 2, tenantsTotal: 1 },
    },
  };
  return { providers, readiness, responses, session };
}

function fusionFixture(adviserModels: string[] = []) {
  const policy: AccessPolicy = {
    policyId: "fixture", enabled: true, providers: [], monthlyBudgetMicros: null, requestCostMicros: null, retainRequestContent: false,
    grantRouting: { strategy: "most_remaining", stickiness: "none", failover: true, staleState: "allow", staleAfterSeconds: 300, switchAtUsedPercent: 90, hysteresisPercent: 10, eligibleGrants: {} },
  };
  const fusion: FusionConfig = { version: 1, modelId: "clawrouter/fusion", enabled: true, adviserModels, aggregatorModel: "perplexity/sonar-pro", adviserTimeoutMs: 1000, maxOutputTokens: 100, maxInputChars: 1000, maxProposalChars: 1000, temperature: 0.7 };
  const call: FusionReadiness["calls"][number] = { stage: "synthesizer", index: null, model: fusion.aggregatorModel, provider: "perplexity", policyAllowed: true, executable: true, verified: false, status: "unverified", reasons: [], estimatedReservationMicros: 0, estimateBasis: "unpriced_request" };
  const calls: FusionReadiness["calls"] = [...adviserModels.map((model, index) => ({ ...call, stage: "adviser" as const, index: index + 1, model, provider: model.split("/")[0] })), call];
  const preview: FusionReadiness = { policyId: policy.policyId, policyEnabled: true, configEnabled: true, executable: true, advertisable: true, readyAdviserCount: adviserModels.length, adviserCount: adviserModels.length, callCount: calls.length, estimatedReservationMicros: 0, budgetConfigured: false, budgetLedger: "unmetered", remainingBudgetMicros: null, budgetSufficientForAll: null, estimateNote: "Complete price unavailable.", calls };
  const responses: Record<string, unknown> = {
    "/v1/providers": { providers: [] }, "/v1/routes": { openaiCompatible: [], manifestProxy: [] },
    "/v1/session": { authenticated: true, auth: "cloudflare_access", role: "admin", email: "admin@example.com", entitlements: { providers: [], catalog: { version: "clawrouter.client-catalog.v1", observedAt: "2026-07-06T12:00:00.000Z", scope: { authType: "access", credentialId: null, principalId: "admin@example.com" }, providers: [] } } },
    "/v1/session/credentials": { credentials: [] }, "/v1/session/usage": { policies: [] },
    "/v1/admin/bootstrap": { policies: [policy], credentials: [], connections: [], users: [], bindings: [], grants: [], rules: [], providers: [], tenants: [], overview: {}, fusion },
    "/v1/admin/fusion/preview": preview,
  };
  return { policy, fusion, call, responses };
}

async function expectA11yClean(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}


test("administrators open personal usage from Usage without changing the overview shell", async ({ page }) => {
  await openDemo(page);
  await expect(page.getByRole("navigation", { name: "console" }).getByRole("button", { name: "My usage", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Usage", exact: true }).click();
  await page.getByRole("button", { name: "My usage", exact: true }).press("Enter");
  const current = page.getByRole("navigation", { name: "console" }).locator("[aria-current]");
  const expectPersonalPage = async () => {
    await expect(page.getByRole("heading", { name: "My usage", exact: true, level: 1 })).toBeVisible();
    await expect(page).toHaveTitle("My usage · ClawRouter Console");
    await expect(current).toHaveText("Usage");
    await expect(current).toHaveAttribute("aria-current", "location");
    await expect(current).toBeInViewport({ ratio: 1 });
  };
  await expectPersonalPage();
  await expect(page.getByText("Usage reporting is not connected in demo mode. No live usage is shown.")).toBeVisible();
  await page.reload();
  await expectPersonalPage();
  await page.goBack();
  await expect(page).toHaveTitle("Usage · ClawRouter Console");
  await expect(current).toHaveText("Usage");
  await expect(current).toHaveAttribute("aria-current", "page");
});
