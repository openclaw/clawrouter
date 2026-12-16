import { expect, test, type Page } from "@playwright/test";
import type { AccessPolicy, AccessUser, AdminBootstrapResponse, AdminUsageRow } from "../src/ui-types";

test("Fusion total prices only the server's executable calls", async ({ page }) => {
  await fixture(page);
  const readiness = {
    policyId: policy.policyId, policyEnabled: true, configEnabled: false, executable: true, advertisable: false,
    readyAdviserCount: 0, adviserCount: 1, callCount: 2, estimatedReservationMicros: 1_000_000,
    budgetConfigured: true, budgetLedger: "ready", remainingBudgetMicros: 8_000_000, budgetSufficientForAll: true,
    estimateNote: "Estimate for currently eligible calls.",
    calls: [
      { stage: "adviser", index: 1, model: "example/adviser", provider: "example", policyAllowed: true, executable: false, verified: false,
        status: "blocked", reasons: ["Price unavailable for this budgeted call."], estimatedReservationMicros: 0, estimateBasis: "unpriced_request" },
      { stage: "synthesizer", index: null, model: "example/final", provider: "example", policyAllowed: true, executable: true, verified: true,
        status: "verified", reasons: [] as string[], estimatedReservationMicros: 1_000_000, estimateBasis: "manifest_pricing" },
    ],
  };
  await page.route("**/v1/admin/fusion/preview", (route) => route.fulfill({ json: readiness }));
  await page.goto("/dashboard/access");
  await page.getByRole("tab", { name: /Fusion/ }).click();
  await page.getByLabel("final synthesizer", { exact: true }).fill("example/final");
  await page.getByRole("button", { name: "Check readiness" }).click();
  await expect(page.locator(".fusionReadinessCalls article").first().locator("b")).toHaveText("Price unavailable");
  await expect(page.locator(".fusionReadinessEstimate strong")).toHaveText("$1.00");

  readiness.executable = false;
  readiness.estimatedReservationMicros = 0;
  Object.assign(readiness.calls[1], { executable: false, verified: false, status: "blocked", estimateBasis: "unpriced_request", estimatedReservationMicros: 0 });
  await page.getByRole("button", { name: "Check readiness" }).click();
  await expect(page.locator(".fusionReadinessCalls article b")).toHaveText(["Price unavailable", "Price unavailable"]);
  await expect(page.locator(".fusionReadinessEstimate strong")).toHaveText("$0.00");
});

for (const phase of ["initial", "background"] as const) {
  test(`${phase} refresh failure leads with its impact and keeps Retry available`, async ({ page }) => {
    const state = await fixture(page);
    state.failBootstrap = phase === "initial";
    await page.goto("/dashboard/catalog");
    if (phase === "background") {
      await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
      state.failBootstrap = true;
      await focusRefresh(page, "2026-07-06T12:01:00.000Z");
    }
    const bar = page.locator(".statusBar");
    const impact = phase === "initial" ? "Some console data is unavailable." : "Displayed data may be out of date.";
    await expect(bar.getByText(impact, { exact: true })).toBeVisible();
    const message = await bar.innerText();
    expect(message.indexOf(impact)).toBeLessThan(message.indexOf("reporting offline"));
    await expect(bar.getByText("connected", { exact: true })).toHaveCount(0);
    state.failBootstrap = false;
    await bar.getByRole("button", { name: "Retry refresh" }).click();
    await expect(bar).toHaveCount(0);
    await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  });
}

test("member quota only shows a prior balance for the same identity and recovers on retry", async ({ page }) => {
  const state = await fixture(page);
  state.role = "user";
  state.failQuota = true;
  await page.goto("/dashboard/catalog");
  await expect(page.locator(".connectionMeta time")).toBeVisible();
  const bar = page.locator(".statusBar");
  await expect(bar).toContainText("Quota data is unavailable.");
  await expect(bar).not.toContainText("out of date");
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  const panel = page.locator(".quotaPanel");
  await expect(panel).toContainText("Quota status unavailable");
  await expect(panel.locator(".quotaNumbers")).toHaveCount(0);
  state.failQuota = false;
  await bar.getByRole("button", { name: "Retry refresh" }).click();
  await expect(bar).toHaveCount(0);
  await expect(panel.locator(".quotaNumbers")).toContainText("$8.00 remaining$10.00 monthly limit · $2.00 used");
  state.failQuota = true;
  await focusRefresh(page, "2026-07-06T12:01:00.000Z");
  await expect(bar).toContainText("Quota data may be out of date.");
  await expect(panel.getByRole("status").locator("time")).toHaveAttribute("datetime", "2026-07-06T12:00:00.000Z");
  await expect(panel).toContainText("last known ledger");
  await expect(panel.locator(".quotaNumbers")).toContainText("$8.00 remaining");
  state.email = "replacement@example.com";
  await focusRefresh(page, "2026-07-06T12:02:00.000Z");
  await expect(page.locator(".tenantSwitch strong")).toHaveText(state.email);
  await expect(bar).toContainText("Quota data is unavailable.");
  await expect(bar).not.toContainText("out of date");
  await expect(panel.locator(".quotaNumbers")).toHaveCount(0);
});

test("a long refresh diagnostic follows Retry at 320px without a scroll", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const state = await fixture(page);
  state.failBootstrap = true;
  state.reportingDiagnostic = "Diagnostic: " + "R".repeat(500);
  await page.goto("/dashboard/catalog");
  const bar = page.locator(".statusBar");
  const retry = bar.getByRole("button", { name: "Retry refresh" });
  await expect(bar).toContainText(state.reportingDiagnostic);
  await page.evaluate(() => document.fonts.ready);
  await expect(retry).toBeInViewport({ ratio: 1 });
  const detail = bar.locator("p").filter({ hasText: state.reportingDiagnostic });
  await expect(detail).toBeVisible();
  const detailBox = (await detail.boundingBox())!;
  const retryBox = (await retry.boundingBox())!;
  expect(retryBox.y + retryBox.height).toBeLessThanOrEqual(detailBox.y);
  expect(detailBox.x + detailBox.width).toBeLessThanOrEqual(320);
  state.failBootstrap = false;
  await retry.click();
  await expect(bar).toHaveCount(0);
});

for (const principal of ["initial", "changed"] as const) {
  test(`bootstrap failure leaves the ${principal} principal without a successful refresh timestamp`, async ({ page }) => {
    const state = await fixture(page);
    if (principal === "changed") {
      await page.goto("/dashboard/home");
      await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
      await expect(page.locator(".connectionMeta time")).toBeVisible();
      state.email = "second@example.com";
    }
    state.failBootstrap = true;
    if (principal === "initial") await page.goto("/dashboard/home");
    else await focusRefresh(page, "2026-07-06T12:01:00.000Z");
    await expect(page.locator(".tenantSwitch strong")).toHaveText(state.email);
    await expect(page.locator(".statusBar")).toContainText("Console data refresh failed");
    await expect(page.locator(".connectionMeta time")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry refresh" })).toBeEnabled();
  });
}

test("a visible dashboard recovers on reconnect without waiting for the next poll", async ({ page, context }) => {
  await page.clock.install({ time: new Date("2026-07-06T11:59:00Z") });
  await page.clock.pauseAt(new Date("2026-07-06T12:00:00Z"));
  const state = await fixture(page);
  await page.goto("/dashboard/home");
  const connection = page.locator(".connectionMeta strong");
  await expect(connection).toHaveText("Connected");

  // Let this read meet Chromium's offline network instead of fulfilling it from the fixture.
  await page.route("**/v1/session", (route) => route.continue(), { times: 1 });
  await context.setOffline(true);
  await page.clock.fastForward(30_000);
  await expect(connection).toHaveText("Needs attention");
  await expect(page.getByRole("button", { name: "Retry refresh" })).toBeVisible();
  const reads = state.bootstrapReads;
  await page.clock.setFixedTime(new Date("2026-07-06T12:00:30Z"));

  await context.setOffline(false);
  await expect(connection).toHaveText("Connected");
  await expect(page.locator(".statusBar")).toHaveCount(0);
  await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-07-06T12:00:30.000Z");
  expect(state.bootstrapReads).toBe(reads + 1);
});

test("a failed background bootstrap retains its snapshot time and recovers on focus", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  const updated = await page.locator(".connectionMeta time").getAttribute("datetime");
  state.failBootstrap = true;
  await focusRefresh(page, "2026-07-06T12:01:00.000Z");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Needs attention");
  await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", updated!);
  state.failBootstrap = false;
  await focusRefresh(page, "2026-07-06T12:02:00.000Z");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", "2026-07-06T12:02:00.000Z");
  await expect(page.locator(".statusBar")).toHaveCount(0);
});

test("successful user edits survive a failed follow-up read", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/dashboard/users");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  const updated = await page.locator(".connectionMeta time").getAttribute("datetime");
  await page.getByRole("textbox", { name: "groups", exact: true }).fill("maintainers");
  state.failAfterWrite = true;
  await page.getByRole("button", { name: "Save user", exact: true }).click();
  await expect(page.locator(".statusBar")).toContainText("saved user");
  await expect(page.locator(".statusBar")).toContainText("Console data refresh failed");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Needs attention");
  await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", updated!);
  await expect(page.getByRole("button", { name: "Save user", exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "groups", exact: true })).toHaveValue("maintainers");
  expect(state.writes).toBe(1);
  state.failBootstrap = false;
  await page.getByRole("button", { name: "Retry refresh" }).click();
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  await expect(page.locator(".statusBar")).toHaveCount(0);
  expect(state.writes).toBe(1);
});

test("partial background refresh reports credential failures without advancing freshness", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  const updated = await page.locator(".connectionMeta time").getAttribute("datetime");
  state.failCredentials = true;
  await focusRefresh(page, "2026-07-06T12:01:00.000Z");
  await expect(page.locator(".statusBar")).toContainText("personal credentials unavailable");
  await expect(page.locator(".connectionMeta time")).toHaveAttribute("datetime", updated!);
  state.failCredentials = false;
  await focusRefresh(page, "2026-07-06T12:02:00.000Z");
  await expect(page.locator(".connectionMeta strong")).toHaveText("Connected");
  await expect(page.locator(".statusBar")).toHaveCount(0);
});

async function focusRefresh(page: Page, time: string) {
  await page.clock.setFixedTime(new Date(time));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function fixture(page: Page) {
  await page.clock.setFixedTime(new Date("2026-07-06T12:00:00.000Z"));
  const state = {
    failQuota: false, failBootstrap: false, failCredentials: false, failAfterWrite: false, reportingDiagnostic: "reporting offline",
    role: "admin", email: "admin@example.com", writes: 0, bootstrapReads: 0,
  };
  const user: AccessUser = { email: "member@example.com", role: "user", tenantId: "default", enabled: true, groups: [], contentRetentionDisabled: false };
  await page.route("**/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "PUT") {
      expect(path).toBe("/v1/admin/access-user-grants/member%40example.com");
      state.writes += 1;
      user.groups = route.request().postDataJSON().groups;
      if (state.failAfterWrite) state.failBootstrap = true;
      await route.fulfill({ json: { user, bindings: [] } });
      return;
    }
    if (path === "/v1/admin/bootstrap") state.bootstrapReads += 1;
    if (path === "/v1/session/usage") expect(new URL(route.request().url()).search).toBe("?budgets_only=true");
    if ((path === "/v1/admin/bootstrap" && state.failBootstrap)
      || (path === "/v1/session/credentials" && state.failCredentials)
      || (path === "/v1/session/usage" && state.role === "user" && state.failQuota)) {
      await route.fulfill({ status: 503, body: state.reportingDiagnostic });
      return;
    }
    const responses: Record<string, unknown> = {
      "/v1/providers": { providers: [] },
      "/v1/routes": { openaiCompatible: [], manifestProxy: [] },
      "/v1/session": { authenticated: true, auth: "cloudflare_access", role: state.role, email: state.email, tenantId: "default", entitlements: { providers: [] } },
      "/v1/session/usage": { policies: [quota] },
      "/v1/session/credentials": { credentials: [] },
      "/v1/admin/bootstrap": {
        policies: [policy], credentials: [], connections: [], users: [user], bindings: [], grants: [], rules: [], providers: [], tenants: [],
        overview: { policiesTotal: 1, policiesActive: 1, tenantsTotal: 1, keysTotal: 0, keysActive: 0, providerCount: 0, openaiCompatibleProviders: 0, manifestRoutes: 0, monthlyBudgetMicros: 10_000_000, requestCostMicros: 0 },
        fusion: { version: 1, modelId: "clawrouter/fusion", enabled: false, adviserModels: [], aggregatorModel: "", adviserTimeoutMs: 10_000, maxOutputTokens: 100, maxInputChars: 1000, maxProposalChars: 1000, temperature: 0.7 },
      } satisfies AdminBootstrapResponse,
    };
    const body = responses[path];
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  return state;
}

const policy = {
  policyId: "team_policy", enabled: true, providers: [], tenantId: "default", monthlyBudgetMicros: 10_000_000, budgetScope: "policy", retainRequestContent: false,
  grantRouting: { strategy: "priority", stickiness: "none", failover: true, staleState: "allow", staleAfterSeconds: 300, switchAtUsedPercent: 90, hysteresisPercent: 10, eligibleGrants: {} },
} satisfies AccessPolicy;
const quota: AdminUsageRow = {
  ...policy, kid: policy.policyId,
  budget: { configured: true, ledger: "ready", limitMicros: 10_000_000, spentMicros: 2_000_000, remainingMicros: 8_000_000 },
};
