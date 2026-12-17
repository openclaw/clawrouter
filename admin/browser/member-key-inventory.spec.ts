import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fixtureResponses } from "./fixtures/session";
import type { ProxyCredential } from "../src/ui-types";

const policyId = "studio";
const budget = { configured: false, ledger: "unmetered", limitMicros: null, spentMicros: 0, remainingMicros: null };
const row = { kid: policyId, policyId, enabled: true, tenantId: "studio", providers: [], monthlyBudgetMicros: null, budget };

function gate() {
  let open!: () => void;
  return { release: () => open(), wait: new Promise<void>(resolve => { open = resolve; }) };
}

async function member(page: Page) {
  const state = { held: true, inline: true, failKeys: false, failPolicies: false, keys: [] as ProxyCredential[],
    keyGate: null as ReturnType<typeof gate> | null, policyGate: null as ReturnType<typeof gate> | null,
    keyReads: 0, requests: [] as {method: string; path: string}[], allowIssue: false };
  await page.route("**/v1/**", async route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method();
    state.requests.push({ method, path });
    if (state.allowIssue && path === "/v1/session/credentials" && method === "POST") {
      state.allowIssue = false;
      const { credentialId, policyId } = route.request().postDataJSON();
      const credential = { credentialId, policyId, enabled: true, active: true, principalId: "member@example.com" };
      state.keys = [credential]; state.failKeys = true;
      return route.fulfill({ status: 201, json: credential });
    }
    if (method !== "GET" || path.startsWith("/v1/admin/")) return route.abort();
    const session = { authenticated: true, auth: "cloudflare_access", role: "user", email: "member@example.com", tenantId: "studio",
      entitlements: { providers: [], ...(state.inline ? { policies: state.held ? [{ policyId, budget }] : [] } : {}) } };
    if (path === "/v1/session") return route.fulfill({ json: session });
    if (path === "/v1/session/credentials") {
      state.keyReads++; await state.keyGate?.wait;
      return route.fulfill(state.failKeys ? { status: 503, json: { error: { message: "Inventory temporarily unavailable" } } } : { json: { credentials: state.keys } });
    }
    if (path === "/v1/session/usage") {
      await state.policyGate?.wait;
      return route.fulfill(state.failPolicies ? { status: 503, json: { error: { message: "Allowance read unavailable" } } } : { json: { policies: state.held ? [row] : [] } });
    }
    const json = fixtureResponses[path]; return route.fulfill({ status: json ? 200 : 404, json: json ?? {} });
  });
  return state;
}
function expectReadsOnly(requests: {method: string; path: string}[]) {
  expect(requests.filter(r => r.method !== "GET" || r.path.startsWith("/v1/admin/"))).toEqual([]);
}
async function refresh(page: Page) { await page.evaluate(() => window.dispatchEvent(new Event("focus"))); }

test("member key inventory: unknown is not empty; keyboard retry recovers confirmed access", async ({ page }, info) => {
  const state = await member(page); state.keyGate = gate(); state.failKeys = true;
  await page.goto("/dashboard/home");
  if (info.project.name === "mobile") await page.getByRole("switch", { name: "Dark mode", checked: false }).click();
  const card = page.locator(".myKeysPanel");
  await expect(card).toContainText("Loading your keys");
  await expect(card).not.toContainText(/0\/0 enabled|No personal keys|No policy assigned/);
  state.keyGate.release(); state.keyGate = null;
  await expect(card).toContainText("Your keys couldn’t be loaded");
  await expect(card).not.toContainText(/0\/0 enabled|No personal keys|No policies available|No policy assigned/);
  expect((await new AxeBuilder({page}).include(".myKeysPanel").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  const retry = card.getByRole("button", { name: "Retry key access" });
  state.failKeys = false; await retry.focus(); await page.keyboard.press("Enter");
  await page.locator(".keyCreate summary").press("Enter");
  await expect(card.getByRole("combobox", { name: "policy", exact: true })).toHaveValue(policyId);
  await expect(card.getByRole("button", { name: "Create key" })).toBeEnabled(); await expect(card).toContainText("No personal keys");
  await expect(card).toContainText("0/0 enabled"); await expect(retry).toHaveCount(0);
  expect(state.keyReads).toBe(2); expectReadsOnly(state.requests);
});

for (const action of ["Retry key access", "Retry refresh"]) {
  for (const phase of ["initial", "stale"]) {
    test(`${phase} inventory: ${action} keeps focus after another failure and admits one read per retry`, async ({ page }) => {
      const state = await member(page);
      state.failKeys = phase === "initial";
      state.keys = [{ credentialId: "old-laptop", policyId, enabled: true, active: true }];
      await page.goto("/dashboard/home");
      const card = page.locator(".myKeysPanel");
      if (phase === "stale") {
        await expect(card).toContainText("old-laptop");
        state.failKeys = true;
        await refresh(page);
      }
      const note = phase === "initial" ? "Your keys couldn’t be loaded." : "Your keys couldn’t be refreshed. Showing the last known key list.";
      const count = phase === "initial" ? "Unavailable" : "Last known: 1/1 enabled";
      const retry = page.getByRole("button", { name: action, exact: true });
      await expect(card.getByRole("status")).toHaveText(note);
      await expect(retry).toBeEnabled();
      await retry.focus();
      const before = state.keyReads;
      state.keyGate = gate();
      try {
        await page.keyboard.press("Enter");
        await expect.poll(() => state.keyReads).toBe(before + 1);
        const pending = page.getByRole("button", { name: action === "Retry key access" ? "Retrying…" : action, exact: true });
        await expect(pending).toBeDisabled();
        await expect(pending).toBeFocused();
        for (let press = 0; press < 3; press++) await page.keyboard.press("Enter");
      } finally { state.keyGate.release(); state.keyGate = null; }
      await expect(retry).toBeEnabled();
      await expect(retry).toBeFocused();
      await expect(card.getByRole("status")).toHaveText(note);
      await expect(card.locator(".dashboardPanelMeta")).toHaveText(count);
      await expect(card.getByText("old-laptop", { exact: true })).toHaveCount(phase === "initial" ? 0 : 1);
      expect(state.keyReads).toBe(before + 1);
      state.failKeys = false;
      state.keys = [{ credentialId: "current-laptop", policyId, enabled: true, active: true }];
      await page.keyboard.press("Enter"); // No re-focusing the recovered Retry button.
      await expect(card).toContainText("current-laptop");
      await expect(card).not.toContainText("old-laptop");
      await expect(card.locator(".dashboardPanelMeta")).toHaveText("1/1 enabled");
      await expect(retry).toHaveCount(0);
      expect(state.keyReads).toBe(before + 2);
      expectReadsOnly(state.requests);
    });
  }

  test(`${action} does not take focus back after Tab or navigation during the read`, async ({ page }) => {
    const state = await member(page);
    state.failKeys = true;
    await page.goto("/dashboard/home");
    const retry = page.getByRole("button", { name: action, exact: true });
    const nav = page.getByRole("navigation", { name: "console" });
    const catalog = nav.getByRole("button", { name: "Catalog", exact: true });
    await expect(retry).toBeEnabled();
    for (const navigate of [false, true]) {
      const before = state.keyReads;
      state.keyGate = gate();
      try {
        await retry.press("Enter");
        await expect.poll(() => state.keyReads).toBe(before + 1);
        if (navigate) {
          await catalog.press("Enter");
          await expect(page.getByRole("heading", { name: "Catalog", exact: true })).toBeVisible();
          await page.goBack();
          await expect(nav.getByRole("button", { name: "Dashboard", exact: true })).toBeFocused();
        } else {
          await page.keyboard.press("Tab");
          const pending = page.getByRole("button", { name: action === "Retry key access" ? "Retrying…" : action, exact: true });
          await expect(pending).not.toBeFocused();
        }
        const moved = await page.locator(":focus").elementHandle();
        state.keyGate.release();
        await expect(retry).toBeEnabled();
        expect(await moved!.evaluate(element => element === document.activeElement)).toBe(true);
      } finally { state.keyGate.release(); state.keyGate = null; }
      expect(state.keyReads).toBe(before + 1);
    }
    expectReadsOnly(state.requests);
  });
}

test("a card retry queued behind automatic refresh owns one pending manual read", async ({ page }) => {
  const state = await member(page);
  state.failKeys = true;
  await page.goto("/dashboard/home");
  const card = page.locator(".myKeysPanel");
  const retry = card.getByRole("button", { name: "Retry key access" });
  await expect(retry).toBeEnabled();
  const before = state.keyReads;
  const automatic = gate(), manual = gate();
  state.keyGate = automatic;
  try {
    await refresh(page);
    await expect.poll(() => state.keyReads).toBe(before + 1);
    await retry.press("Enter");
    const pending = card.getByRole("button", { name: "Retrying…" });
    await expect(pending).toBeDisabled();
    await expect(pending).toBeFocused();
    await expect(page.getByRole("button", { name: "Retry refresh", exact: true })).toBeDisabled();
    await page.keyboard.press("Enter");
    state.keyGate = manual;
    automatic.release();
    await expect.poll(() => state.keyReads).toBe(before + 2);
    await refresh(page);
    await page.keyboard.press("Enter");
    manual.release();
    await expect(retry).toBeEnabled();
    await expect(retry).toBeFocused();
    expect(state.keyReads).toBe(before + 2);
    expectReadsOnly(state.requests);
  } finally { automatic.release(); manual.release(); state.keyGate = null; }
});

for (const previous of [false, true]) {
  test(`detached ${previous ? "stale" : "unavailable"} policy recovery owns both retries without blocking navigation`, async ({ page }) => {
    const state = await member(page);
    state.inline = false;
    state.failPolicies = !previous;
    state.keys = [{ credentialId: "old-laptop", policyId, enabled: true, active: true }];
    await page.goto("/dashboard/home");
    const card = page.locator(".myKeysPanel"), bar = page.locator(".refreshNotice");
    const note = previous ? "Your policies couldn’t be refreshed. Showing the last known selection." : "Your policies couldn’t be loaded.";
    if (previous) {
      await page.locator(".keyCreate summary").press("Enter");
      await expect(card.getByRole("combobox", { name: "policy", exact: true })).toHaveValue(policyId);
      state.failPolicies = true;
      await refresh(page);
    }
    await expect(card.getByRole("status")).toHaveText(note);
    const start = state.requests.length;
    const pending = gate();
    state.policyGate = pending;
    state.keys = [{ credentialId: "current-laptop", policyId, enabled: true, active: true }];
    try {
      await bar.getByRole("button", { name: "Retry refresh" }).press("Enter");
      await expect(card).toContainText("current-laptop"); // Credentials settled; policy fallback has not.
      await expect(card.getByRole("status")).toHaveText(note);
      await expect(card).not.toContainText("No policy assigned");
      await expect(card.getByRole("button", { name: "Retrying…" })).toBeDisabled();
      const shellRetry = bar.getByRole("button", { name: "Retry refresh" });
      await expect(shellRetry).toBeDisabled();
      await expect(shellRetry).toBeFocused();
      await page.keyboard.press("Enter");
      await refresh(page);
      const nav = page.getByRole("navigation", { name: "console" });
      await nav.getByRole("button", { name: "Catalog", exact: true }).press("Enter");
      await expect(page.getByRole("heading", { name: "Catalog", exact: true })).toBeVisible();
      await page.goBack();
      await expect(nav.getByRole("button", { name: "Dashboard", exact: true })).toBeFocused();
      await expect(card.getByRole("button", { name: "Retrying…" })).toBeDisabled();
      pending.release();
      await expect(card.getByRole("button", { name: "Retry key access" })).toBeEnabled();
      await expect(card.getByRole("status")).toHaveText(note);
      await expect(nav.getByRole("button", { name: "Dashboard", exact: true })).toBeFocused();
      state.policyGate = null;
      state.failPolicies = false;
      await card.getByRole("button", { name: "Retry key access" }).press("Enter");
      await expect(card.getByRole("status")).toHaveCount(0);
      await page.locator(".keyCreate summary").press("Enter");
      await expect(card.getByRole("combobox", {name: "policy", exact: true})).toHaveValue(policyId);
      const reads = state.requests.slice(start);
      for (const path of ["/v1/session/credentials", "/v1/session/usage"]) expect(reads.filter(r => r.path === path)).toHaveLength(2);
      expectReadsOnly(state.requests);
    } finally { pending.release(); state.policyGate = null; }
  });
}

for (const outcome of ["rejected", "uncertain"] as const) {
  for (const alternate of [false, true]) {
    test(`credential feedback: ${outcome} rotation, ${alternate ? "notice and shell" : "notice alone"} share one recovery read`, async ({ page }) => {
      const state = await member(page);
      state.keys = [{ credentialId: "studio-laptop", policyId, enabled: true, active: true }];
      let rotations = 0;
      await page.route("**/v1/session/credentials/studio-laptop/rotate", route => {
        expect(route.request().method()).toBe("POST");
        rotations++;
        state.failKeys = true; // Metadata reconciliation after the write fails.
        return outcome === "uncertain" ? route.abort("failed") : route.fulfill({ status: 409,
          json: { error: { code: "credential_inactive", message: "only an active credential can be rotated" } } });
      });
      await page.goto("/dashboard/home");
      const card = page.locator(".myKeysPanel"), alert = card.getByRole("alert");
      const notice = card.getByRole("button", { name: "Refresh keys", exact: true });
      const shell = page.getByRole("button", { name: "Retry refresh", exact: true });
      await page.locator(".myKeysList summary").press("Enter");
      await card.getByRole("button", { name: "Renew", exact: true }).click();
      await expect(card).toContainText("Showing the last known key list");
      await expect(shell).toBeEnabled();
      await expect(alert).toBeVisible();
      const error = await alert.innerText();
      if (outcome === "uncertain") expect(error).toContain("the server may have applied it");
      else expect(error).not.toContain("could not be confirmed");
      const start = state.requests.length, before = state.keyReads;
      const pending = gate();
      state.keyGate = pending;
      try {
        await notice.press("Enter");
        await expect.poll(() => state.keyReads).toBe(before + 1);
        const reading = card.getByRole("button", { name: "Refreshing keys…", exact: true });
        await expect(reading).toBeDisabled();
        await expect(reading).toBeFocused();
        await page.keyboard.press("Enter");
        if (alternate) {
          await expect(shell).toBeDisabled();
          await shell.focus();
          await page.keyboard.press("Enter");
        }
        await page.keyboard.press("Space");
        await expect(alert).toHaveText(error);
        pending.release();
        await expect(notice).toBeEnabled();
        const focused = alternate ? shell : notice;
        await expect(focused).toBeFocused();
        for (const path of ["/v1/session", "/v1/session/credentials", "/v1/session/usage"]) {
          expect(state.requests.slice(start).filter(r => r.path === path)).toHaveLength(1);
        }
        state.keyGate = null;
        state.failKeys = false;
        await page.keyboard.press("Enter"); // A new, intentional read is admitted after failure.
        await expect(card.getByRole("status")).toHaveCount(0);
        await expect(card.locator(".dashboardPanelMeta")).toHaveText("1/1 enabled");
        await expect(shell).toHaveCount(0);
        await expect(alert).toHaveText(error); // A read cannot turn the write into success or erase uncertainty.
        await expect(card.locator(".issuedKey")).toHaveCount(0);
        expect(state.keyReads).toBe(before + 2);
        expect(rotations).toBe(1);
        expectReadsOnly(state.requests);
      } finally { pending.release(); state.keyGate = null; }
    });
  }
}

test("a confirmed unassigned member sees a next step instead of an impossible create action", async ({ page }) => {
  const state = await member(page); state.held = false;
  await page.goto("/dashboard/home"); const card = page.locator(".myKeysPanel");
  await expect(card).toContainText("Ask an administrator for access"); await expect(card).toContainText("No personal keys");
  await expect(card).not.toContainText("Create one"); await expect(card.getByRole("button", { name: "Create key" })).toHaveCount(0);
  expectReadsOnly(state.requests);
});

test("a missing policy projection is not a confirmed empty list; failed fallback is retryable", async ({ page }) => {
  const state = await member(page); state.inline = false; state.policyGate = gate(); state.failPolicies = true;
  await page.goto("/dashboard/home"); const card = page.locator(".myKeysPanel");
  await expect(card).toContainText("Loading your policies"); await expect(card).toContainText("No personal keys");
  await expect(card).not.toContainText(/No policy assigned|Create one/);
  state.policyGate.release(); state.policyGate = null;
  await expect(card).toContainText("Your policies couldn’t be loaded"); await expect(card).not.toContainText("No policy assigned");
  state.failPolicies = false; await card.getByRole("button", {name:"Retry key access"}).press("Enter");
  await page.locator(".keyCreate summary").press("Enter");
  await expect(card.getByRole("combobox", {name:"policy",exact:true})).toHaveValue(policyId); expectReadsOnly(state.requests);
});

test("a failed background read keeps labeled last-known keys and the member's creation draft", async ({ page }) => {
  const state = await member(page); state.keys = [{ credentialId:"laptop", policyId, enabled:true, active:true }];
  await page.goto("/dashboard/home"); const card = page.locator(".myKeysPanel");
  await page.locator(".keyCreate summary").press("Enter");
  const name = card.getByRole("textbox", {name:"Name (optional)"}); await name.fill("Next laptop");
  state.failKeys = true; await refresh(page);
  await expect(card).toContainText("Last known: 1/1 enabled"); await expect(card).toContainText("Showing the last known key list");
  await page.locator(".myKeysList summary").press("Enter");
  await expect(card.getByRole("button", {name:"Create key"})).toBeDisabled(); await expect(card.getByRole("button", {name:"Renew"})).toBeDisabled();
  await expect(card.getByRole("button", {name:"Revoke"})).toBeEnabled();
  state.failKeys = false; state.keys = []; await card.getByRole("button", {name:"Retry key access"}).press("Enter");
  await expect(card).toContainText("No personal keys"); await expect(name).toHaveValue("Next laptop");
  await expect(card.getByRole("button", {name:"Create key"})).toBeEnabled(); expectReadsOnly(state.requests);
});

test("inventory retry cannot replay credential issuance or restore a dismissed secret", async ({ page }) => {
  const state = await member(page); state.allowIssue = true;
  await page.goto("/dashboard/home"); const card = page.locator(".myKeysPanel");
  await page.locator(".keyCreate summary").press("Enter");
  await card.getByRole("button", {name:"Create key"}).click();
  await expect(card).toContainText("Showing the last known key list");
  await expect(card.locator(".issuedKey")).toBeVisible(); await card.getByRole("button",{ name:"Dismiss",exact:true }).click();
  const start = state.requests.length; state.failKeys = false;
  await card.getByRole("button", { name:"Retry key access" }).press("Enter");
  await expect(card.getByRole("button", { name:"Create key" })).toBeEnabled();
  await expect(card.locator(".issuedKey")).toHaveCount(0); expectReadsOnly(state.requests.slice(start));
  expect(state.requests.filter(r => r.method !== "GET")).toEqual([{ method:"POST", path:"/v1/session/credentials" }]);
});

test("current keys show seven-day activity and disclose IDs on demand", async ({ page, isMobile }) => {
  const state = await member(page);
  const from = Date.UTC(2026, 6, 1);
  const keys = [
    { credentialId: "key_one", name: "Laptop", policyId, active: true, enabled: true, activity: { from, calls: 12, tokens: 345, lastActiveAt: from + 60000 } },
    { credentialId: "key_two", name: "Desktop", policyId, active: true, enabled: true, activity: { from, calls: 0, tokens: 0, lastActiveAt: null } },
    { credentialId: "key_three", policyId, active: true, enabled: true },
    { credentialId: "key_old", name: "Old laptop", policyId, active: false, enabled: false },
  ];
  state.keys = keys;
  const inventory = page.waitForRequest("**/v1/session/credentials?activity=1");
  await page.goto("/dashboard/home");
  await inventory;
  const list = page.locator(".myKeysList");
  await expect(list.locator("strong")).toHaveText(["Laptop", "Desktop", "Unnamed key"]);
  const first = list.locator("article").first();
  await expect(first).toContainText("12 calls · 345 tokens");
  await expect(page.locator(".myKeysPanel .panelIntro")).toContainText("only each key’s current policy and location");
  await expect(page.locator(".myKeysPanel .panelIntro")).toContainText("7 days · UTC");
  await expect(first).toContainText("Last active here: 2026-07-01 00:01 UTC");
  await expect(list).toContainText("0 calls · 0 tokens");
  await expect(list.locator("article").nth(1)).toContainText("Last active here: Unknown");
  await expect(list).toContainText("Activity unavailable");
  const id = first.locator("code");
  const name = first.locator("summary");
  await expect(id).toBeHidden();
  await expect(name).toHaveAttribute("title", "Key ID: key_one");
  await expect(first.getByRole("button", { name: "Renew" })).toHaveCount(0);
  await expect(page.locator(".myKeysCreate")).toBeHidden();
  if (isMobile) await name.tap();
  else await name.press("Enter");
  await expect(id).toBeVisible();
  await expect(id).toContainText("key_one");
  await first.getByRole("button", { name: "Rename" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(name).toBeFocused();
  await page.keyboard.press("Space");
  await expect(id).toBeHidden();
  await page.getByRole("checkbox", { name: "Show revoked" }).check();
  await expect(list.getByText("Old laptop")).toBeVisible();
  await expect(id).toBeHidden();
  expectReadsOnly(state.requests);
});

test("key search filters names and policies without revealing revoked keys or writing", async ({ page }) => {
  const state = await member(page);
  state.keys = Array.from({ length: 7 }, (_, i) => ({ credentialId: `fixture-${i}`, policyId, principalId: "member@example.com", name: `Laptop ${i}`, enabled: i !== 6, active: i !== 6 }));
  await page.goto("/dashboard/home");
  const search = page.getByRole("searchbox", { name: "Search keys by name or policy" });
  await search.fill("laptop 6");
  await expect(page.getByText("No matching keys.", { exact: false })).toBeVisible();
  await page.getByLabel(/Show revoked/).check();
  await expect(page.locator(".myKeysList article")).toHaveCount(1);
  await expect(page.locator(".myKeysList article")).toContainText("Laptop 6");
  await search.fill("STUDIO");
  await expect(page.locator(".myKeysList article")).toHaveCount(7);
  expectReadsOnly(state.requests);
});
