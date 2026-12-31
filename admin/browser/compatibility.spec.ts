import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fixtureResponses } from "./fixtures/session";
import type { CompatibilityReport } from "../../shared/codex-compatibility";

const report: CompatibilityReport = {
  repository: "example-org/router-fork", checkedAt: "2026-12-31T00:00:00Z", latest: "0.180.0", run: 12345, attempt: 2, inProgress: false,
  sha: "0123456789abcdef0123456789abcdef01234567", startedAt: "2026-12-30T12:00:00Z",
  checks: [{ version: "0.169.0", job: 6789, attempt: 1, routing: "passed", files: "unverified", steering: "failed" }],
};

async function member(page: Page) {
  const state = { email: "member@example.test", status: 200, report, wait: undefined as Promise<void> | undefined, requests: [] as string[] };
  await page.route("**/v1**", async route => {
    const path = new URL(route.request().url()).pathname;
    state.requests.push(path);
    if (path === "/v1/session/compatibility") {
      const status = state.status, body = structuredClone(state.report), wait = state.wait;
      if (wait) await wait;
      await route.fulfill({ status, json: status === 200 ? body : { error: { code: "compatibility_unavailable" } } }).catch(() => {});
      return;
    }
    const response = path === "/v1/session"
      ? { ...(fixtureResponses[path] as object), email: state.email, subject: state.email }
      : fixtureResponses[path];
    await route.fulfill({ status: response ? 200 : 404, json: response ?? {} });
  });
  return state;
}

test("member can navigate, return, and open a deep link with exact evidence", async ({ page }) => {
  const state = await member(page);
  await page.goto("/dashboard/catalog");
  const link = page.getByRole("button", { name: "Codex compatibility" });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/dashboard\/compatibility$/);
  await expect(page.getByRole("heading", { name: "Checks failed on 0.169.0" })).toBeVisible();
  await expect(page.getByRole("row", { name: /0.169.0/ })).toContainText("Not verified");
  await expect(page.getByText("No results for file reads or patches in this run.")).toBeVisible();
  await expect(page.getByRole("link", { name: "View Codex 0.169.0 job" })).toHaveAttribute("href", "https://github.com/example-org/router-fork/actions/runs/12345/job/6789");
  await expect(page.getByRole("row", { name: /0.169.0/ })).toContainText("Attempt 1");
  await expect(page.getByText(/example-org.router-fork · Latest main run/)).toBeVisible();
  await expect(page.getByRole("link", { name: /View run/ })).toHaveAttribute("href", "https://github.com/example-org/router-fork/actions/runs/12345/attempts/2");
  await expect(page.getByRole("link", { name: "Run history" })).toHaveAttribute("href", "https://github.com/example-org/router-fork/actions/workflows/ci.yml?query=branch%3Amain+event%3Apush");
  await expect(page.getByRole("link", { name: /Release notes/ })).toHaveAttribute("href", "https://github.com/openai/codex/releases/tag/rust-v0.180.0");
  await page.goBack();
  await expect(page).toHaveURL(/dashboard\/catalog$/);
  await expect(link).toBeFocused();
  await page.goto("/dashboard/compatibility");
  await expect(page.getByRole("heading", { name: "Checks by version" })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Catalog", exact: true }).press("Enter");
  await expect(link).toBeFocused();
  await expect(page).toHaveURL(/dashboard\/catalog$/);
  expect(state.requests.some(path => path.startsWith("/v1/admin/"))).toBe(false);
});

for (const colorScheme of ["light", "dark"] as const) {
  test("populated matrix has accessible results and no overflow in " + colorScheme, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 720 });
    await page.emulateMedia({ colorScheme });
    const state = await member(page);
    state.report = { ...report, checks: [{ ...report.checks[0], files: "pending" },
      { version: "0.164.0", job: 6790, attempt: 2, routing: "passed", files: "unverified", steering: "passed" }] };
    await page.goto("/dashboard/compatibility");
    await expect(page.getByRole("row", { name: /0.169.0/ })).toContainText("Pending");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(audit.violations).toEqual([]);
  });
}

test("loading, failure, retry and unavailable release stay honest", async ({ page }) => {
  const state = await member(page);
  let release!: () => void;
  state.wait = new Promise<void>(resolve => { release = resolve; });
  state.status = 503;
  await page.goto("/dashboard/compatibility");
  await expect(page.getByRole("heading", { name: "Checking Codex compatibility…" })).toBeVisible();
  release();
  await expect(page.getByRole("heading", { name: "Results unavailable" })).toBeVisible();
  state.wait = undefined;
  state.status = 200;
  state.report = { ...report, latest: null, checks: [{ ...report.checks[0], steering: "unverified" }] };
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("heading", { name: "Latest release unavailable" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Codex releases" })).toHaveAttribute("href", "https://github.com/openai/codex/releases");
});

test("session change discards the previous report and page remains accessible", async ({ page }) => {
  const state = await member(page);
  await page.goto("/dashboard/compatibility");
  await expect(page.getByRole("heading", { name: "Checks failed on 0.169.0" })).toBeVisible();
  state.email = "second@example.test";
  state.report = { ...report, latest: "0.200.0", checks: [] };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "Codex 0.200.0 is not verified" })).toBeVisible();
  await expect(page.getByText("0.169.0", { exact: true })).toHaveCount(0);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(audit.violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("unconfigured installations show setup guidance without an unrelated CI link", async ({ page }) => {
  await member(page);
  await page.route("**/v1/session/compatibility", route => route.fulfill({ status: 503, json: { error: { code: "compatibility_not_configured" } } }));
  await page.goto("/dashboard/compatibility");
  await expect(page.getByRole("heading", { name: "Compatibility not configured" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(0);
  await expect(page.getByText(/Ask your administrator/)).toBeVisible();
});
