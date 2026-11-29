import snapshot from "../../worker/generated/provider-snapshot.json" with { type: "json" };
import { emptyUsageSnapshot } from "../../worker/usage-sharding";
import { expect, test, type Page } from "@playwright/test";

const now = new Date("2030-01-01T00:00:00Z");
const policy = { policyId: "pool", enabled: true, providers: ["anthropic"], grantRouting: { eligibleGrants: {}, environmentFallback: true, staleState: "allow", staleAfterSeconds: 300, includedQuotaReservePercent: 0 } };
const grant = { key: "oauth/pool/claude", scope: "policies", scopeId: "pool", tokenRef: "claude", provider: "anthropic", kind: "subscription", label: "Fixture login", enabled: true, usable: true, hasRefreshToken: true, credentialStatus: "active", credentialFields: [], scopes: [], selectedCount: 1, priority: 100, weight: 1, quotaWindows: [], quotaStatus: "unknown" };
async function fixture(page: Page, fields: Record<string, unknown> | Record<string, unknown>[] = {}, role = "admin", failed = false) {
  const logins = (Array.isArray(fields) ? fields : [fields]).map(overrides => ({ ...grant, ...overrides }));
  const session = { authenticated: true, auth: "cloudflare_access", role, email: "operator@example.test", subject: null, tenantId: "default", groups: [] };
  await page.clock.setFixedTime(now);
  await page.route("**/v1/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/v1/session/usage" && url.search === "?budgets_only=true") {
      await route.fulfill({ json: { session, policies: [], usage: emptyUsageSnapshot("not_requested") } });
      return;
    }
    if (failed && path === "/v1/admin/bootstrap") { await route.fulfill({ status: 503, json: { error: { message: "fixture read unavailable" } } }); return; }
    const bodies: Record<string, unknown> = {
      "/v1/providers": { providers: snapshot.providers.filter(provider => provider.id === "anthropic") }, "/v1/routes": { openaiCompatible: [], manifestProxy: [] },
      "/v1/session": { ...session, entitlements: { providers: [] } },
      "/v1/session/credentials": { credentials: [] },
      "/v1/admin/usage": { policies: [], usage: emptyUsageSnapshot() },
      "/v1/admin/bootstrap": { policies: [policy], credentials: [], users: [], bindings: [], grants: [...logins, { ...grant, key: "oauth/pool/setup", tokenRef: "setup", label: "Healthy fallback", hasRefreshToken: false }], rules: [], providers: [], connections: [], fusion: { enabled: false, adviserModels: [], aggregatorModel: "" }, overview: null, tenants: [] },
      "/v1/admin/upstream-grants/usage": { days: 7, retentionDays: 30, grants: [], lanes: [], daily: [] },
    };
    await route.fulfill({ status: path in bodies ? 200 : 404, json: bodies[path] ?? {} });
  });
}
for (const [hours, label] of [[72, "Session expires within 3 days"], [12, "Session expires within 12 hours"], [0, "Refresh/session expiry reached"]] as const) {
  test(`dashboard warns at ${hours} hours despite healthy fallback and opens the affected grant`, async ({ page }) => {
    await fixture(page, { refreshTokenExpiresAt: new Date(+now + hours * 3600000).toISOString(), lastManualAuthorizationAt: "2029-12-05T00:00:00Z" });
    await page.goto("/dashboard");
    const health = page.getByRole("region", { name: "Pool refresh expiry health" });
    await expect(health).toContainText(label);
    await expect(health.getByRole("heading", { name: "Pool health · login deadlines" })).toBeVisible();
    await expect(health).toContainText(hours === 0 ? "1 deadline reached." : "1 deadline approaching.");
    await health.getByRole("button", { name: "Renew Fixture login" }).click();
    await expect(page.getByRole("heading", { name: "Edit upstream grant" })).toBeVisible();
    await expect(page.getByLabel("Refresh session lifetime")).toContainText(label);
    await expect(page.getByLabel("Refresh session lifetime")).toContainText("Automatic refresh does not reset this date");
  });
}
test("unknown expiry has no false dashboard alarm and is explicit on subscription cards", async ({ page }) => {
  await fixture(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Routing and access at a glance" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Pool refresh expiry health" })).toHaveCount(0);
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
  await expect(page.getByText("Refresh/session expiry unknown", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Refresh session lifetime")).toContainText("Last manual authorization: Unknown");
  await expect(page.getByLabel("Refresh session lifetime")).toHaveCount(1);
});
test("known distant expiry is displayed without an early warning", async ({ page }) => {
  await fixture(page, { refreshTokenExpiresAt: "2030-02-01T00:00:00Z" });
  await page.goto("/dashboard/subscriptions");
  await expect(page.getByText("Refresh/session expiry", { exact: true })).toBeVisible();
  await expect(page.getByText(/Session expires within/)).toHaveCount(0);
});
test.describe("local dates around UTC New Year", () => {
  test.use({ locale: "en-US", timezoneId: "America/Los_Angeles" });

  test("the pool distinguishes a reached deadline from one a minute away", async ({ page }) => {
    const reached = "2030-01-01T00:00:00Z";
    const imminent = "2030-01-01T00:01:00Z";
    await fixture(page, [
      { label: "Primary login", refreshTokenExpiresAt: reached },
      { key: "oauth/pool/secondary", tokenRef: "secondary", label: "Secondary login", refreshTokenExpiresAt: imminent },
    ]);
    await page.goto("/dashboard");
    const health = page.getByRole("region", { name: "Pool refresh expiry health" });
    await expect(health).toContainText("1 deadline reached. 1 deadline approaching.");
    for (const [stamp, localTime, label] of [
      [reached, "12/31/2029, 4:00:00 PM", "Refresh/session expiry reached"],
      [imminent, "12/31/2029, 4:01:00 PM", "Session expires within 12 hours"],
    ]) {
      const lifetime = health.getByLabel("Refresh session lifetime").filter({ hasText: label });
      await expect(lifetime.locator("time")).toHaveAttribute("datetime", stamp);
      await expect(lifetime.locator("time")).toHaveText(localTime);
    }
  });
});

test("failed admin reads say expiry health is unavailable, not all clear", async ({ page }) => {
  await fixture(page, {}, "admin", true);
  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Pool refresh expiry health" })).toContainText("unavailable or stale");
});
test("member dashboard never exposes private grant deadlines", async ({ page }) => {
  await fixture(page, { refreshTokenExpiresAt: "2030-01-01T12:00:00Z" }, "user");
  await page.goto("/dashboard");
  await expect(page.getByText("No quota pools assigned", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your gateway, operator" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Pool refresh expiry health" })).toHaveCount(0);
  expect(await page.pageErrors()).toEqual([]);
});
