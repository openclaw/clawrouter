import { normalizeRequestCosts } from "../../shared/request-pricing.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { errorMessage, knownPolicyProviders, optionalNumber, parseEligibleGrants, unique } from "../src/domain.ts";
import { consoleStatusPresentation } from "../src/status-display.ts";
import { policyBudgetMicros, optionalRequestPriceMicros, dollarInputFromMicros, requestPricesInput, requestPricesMicros } from "../src/request-price-input.ts";

// Run the actual owner without installing React; browser journeys cover rendering and events.
const hookSource = stripTypeScriptTypes(await readFile(new URL("../src/hooks/access/use-policy-admin.ts", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "").replace("export function usePolicyAdmin", "function usePolicyAdmin");
const config = await readFile(new URL("../src/ui-config.ts", import.meta.url), "utf8");
const defaultPolicy = evaluate(config.slice(config.indexOf("export const defaultPolicy"), config.indexOf("export const defaultAccess")), "defaultPolicy");
const rolePresets = evaluate(config.slice(config.indexOf("export const rolePresets"), config.indexOf("export const adminViews")), "rolePresets");
const helpers = await readFile(new URL("../src/ui-helpers.ts", import.meta.url), "utf8");
const policyFormFromPolicy = new Function("dollarInputFromMicros", "requestPricesInput", `${stripTypeScriptTypes(helpers.slice(helpers.indexOf("export function policyFormFromPolicy"), helpers.indexOf("export function adminOverviewFromPolicies"))).replace("export function", "function")}\nreturn policyFormFromPolicy;`)(dollarInputFromMicros, requestPricesInput);

const shell = await readFile(new URL("../src/app-shell.tsx", import.meta.url), "utf8");
const addStart = shell.indexOf("onAdd={(service) => {") + "onAdd={(service) => {".length;
const catalogAdd = new Function("setPolicyForm", "setAccessTab", "navigateTo", "service", shell.slice(addStart, shell.indexOf("\n            }}", addStart)));

test("policy budgets reject values that would round, overflow or turn a malformed amount into zero", async () => {
  const fixture = ready();
  for (const [field, value, feedback] of [
    ["dailyBudgetMicros", "1.00000100000000001", /Daily budget.*0\.000001/],
    ["weeklyBudgetMicros", "9007199254.740992", /Weekly budget.*9,007,199,254\.740991/],
    ["monthlyBudgetMicros", "4e-7", /Monthly budget.*0\.000001/],
    ["monthlyBudgetMicros", "-0.01", /Monthly budget.*non-negative/],
    ["monthlyBudgetMicros", "$", /Monthly budget.*non-negative/],
    ["monthlyBudgetMicros", "1,2", /Monthly budget.*non-negative/],
  ]) {
    change(fixture, { dailyBudgetMicros: "", weeklyBudgetMicros: "", monthlyBudgetMicros: "", [field]: value });
    const save = fixture.render().policies.save(event);
    assert.equal(fixture.requests.length, 0);
    await save;
    assert.match(fixture.render().policies.error, feedback);
    assert.equal(fixture.render().policies.form[field], value);
  }
});

test("routing percentages reject invalid values and retain the inclusive bounds and blank defaults", async () => {
  const fixture = ready();
  for (const [field, value, label] of [
    ["grantSwitchAtUsedPercent", "-0.1", "Switch at used"], ["grantSwitchAtUsedPercent", "NaN", "Switch at used"],
    ["grantHysteresisPercent", "100.01", "Switch margin"], ["grantHysteresisPercent", "Infinity", "Switch margin"],
  ]) {
    change(fixture, { grantSwitchAtUsedPercent: "87.5", grantHysteresisPercent: "2.25", [field]: value });
    await fixture.render().policies.save(event);
    assert.equal(fixture.requests.length, 0);
    assert.equal(fixture.render().policies.error, label + ": enter a percentage from 0 to 100.");
    assert.equal(fixture.render().policies.form[field], value);
  }
  for (const [start, margin, expectedStart, expectedMargin] of [["0", "100", 0, 100], ["", "", 90, 10]]) {
    change(fixture, { grantSwitchAtUsedPercent: start, grantHysteresisPercent: margin });
    const save = fixture.render().policies.save(event);
    const request = fixture.requests.at(-1), submitted = JSON.parse(request.init.body);
    assert.equal(submitted.grantRouting.switchAtUsedPercent, expectedStart);
    assert.equal(submitted.grantRouting.hysteresisPercent, expectedMargin);
    request.resolve(submitted);
    await save;
  }
});

test("only the switch threshold and margin accept fractions in grant routing", async () => {
  for (const [field, value] of [["grantStaleAfterSeconds", "300.5"], ["grantIncludedQuotaReservePercent", "1.5"]]) {
    const fixture = ready();
    change(fixture, { grantSwitchAtUsedPercent: "87.5", grantHysteresisPercent: "2.25", [field]: value });
    await fixture.render().policies.save(event);
    assert.equal(fixture.requests.length, 0);
    assert.match(fixture.render().policies.error, /non-negative safe integer/);
  }
});

test("an unrelated edit preserves stored budgets through the last safe microdollar", async () => {
  const fixture = mount();
  const budgets = { dailyBudgetMicros: Number.MAX_SAFE_INTEGER - 2, weeklyBudgetMicros: Number.MAX_SAFE_INTEGER - 8, monthlyBudgetMicros: Number.MAX_SAFE_INTEGER };
  hydrate(fixture, [{ ...policy("policy_a"), ...budgets }]);
  const form = fixture.render().policies.form;
  assert.equal(form.dailyBudgetMicros, "9007199254.740989");
  assert.equal(form.weeklyBudgetMicros, "9007199254.740983");
  assert.equal(form.monthlyBudgetMicros, "9007199254.740991");
  change(fixture, { tenantId: "new-tenant" });
  const save = fixture.render().policies.save(event);
  const submitted = JSON.parse(fixture.requests[0].init.body);
  for (const [field, micros] of Object.entries(budgets)) assert.equal(submitted[field], micros);
  fixture.requests[0].resolve(submitted);
  await save;
});

test("policy budgets accept grouped dollars, scientific notation and redundant precision exactly", async () => {
  const fixture = ready();
  change(fixture, { dailyBudgetMicros: "  $ 1,234.5678900 ", weeklyBudgetMicros: ".2000e-5", monthlyBudgetMicros: "+.00000100" });
  const save = fixture.render().policies.save(event);
  const submitted = JSON.parse(fixture.requests[0].init.body);
  assert.equal(submitted.dailyBudgetMicros, 1_234_567_890);
  assert.equal(submitted.weeklyBudgetMicros, 2);
  assert.equal(submitted.monthlyBudgetMicros, 1);
  fixture.requests[0].resolve(submitted);
  await save;
});

test("bootstrap initializes once, preserves an early New draft, and clean selected rows reconcile", () => {
  const fixture = mount();
  fixture.render().policies.startNew();
  hydrate(fixture, [policy("policy_a")]);
  assert.equal(fixture.render().policies.selectedId, "");
  assert.equal(fixture.render().policies.form.policyId, "");
  fixture.render().policies.edit(policy("policy_a"));
  hydrate(fixture, [policy("policy_a", "updated")]);
  assert.equal(fixture.render().policies.form.tenantId, "updated");
});

test("initial hydration gates writes without retiring bootstrap or replacing an early New draft", async () => {
  const fixture = mount();
  const snapshot = fixture.render().captureHydration();
  fixture.render().policies.startNew();
  change(fixture, { policyId: "policy_a", allProviders: true, tenantId: "early-draft" });
  const save = fixture.render().policies.save(event);
  assert.equal(fixture.requests.length, 0);
  await save;
  await fixture.render().policies.revoke("policy_a");
  assert.equal(fixture.requests.length, 0);
  assert.equal(fixture.render().captureHydration(), snapshot);
  assert.equal(fixture.render().policies.ready, false);
  assert.equal(fixture.render().policies.busy, false);
  assert.deepEqual(fixture.statuses, []);
  fixture.render().hydrate([policy("policy_a")], session, snapshot);
  assert.equal(fixture.render().policies.ready, true);
  assert.equal(fixture.render().policies.selectedId, "");
  assert.equal(fixture.render().policies.form.tenantId, "early-draft");
  assert.equal(fixture.render().policies.error, "");
  await fixture.render().policies.save(event);
  assert.equal(fixture.requests.length, 0);
  assert.match(fixture.render().policies.error, /already exists/);
  assert.equal(fixture.render().policies.items[0].tenantId, "default");
});

test("only admitted initial hydration enables writes, including a valid empty policy list", async () => {
  const fixture = mount();
  fixture.render().policies.startNew();
  change(fixture, { policyId: "policy_new", allProviders: true, tenantId: "early-draft" });
  const owner = fixture.render(), snapshot = owner.captureHydration();
  owner.hydrate([], session, null);
  owner.hydrate([], session, snapshot + 1);
  assert.equal(fixture.render().policies.ready, false);
  await owner.policies.save(event);
  assert.equal(fixture.requests.length, 0);
  owner.hydrate([], session, snapshot);
  assert.equal(fixture.render().policies.ready, true);
  assert.equal(fixture.render().policies.form.tenantId, "early-draft");
  const save = owner.policies.save(event); // Admission observes accepted hydration before rerender.
  assert.equal(fixture.requests.length, 1);
  fixture.requests[0].resolve(policy("policy_new", "early-draft"));
  await save;
  fixture.render().hydrate([], session, snapshot); // A retired read cannot unset readiness.
  assert.equal(fixture.render().policies.ready, true);
  assert.equal(fixture.render().policies.selectedId, "policy_new");
});

test("dirty drafts survive repeated hydration and discard reads the latest server row", () => {
  const fixture = ready();
  change(fixture, { tenantId: "draft" });
  hydrate(fixture, [policy("policy_a", "first-refresh"), policy("policy_b")]);
  hydrate(fixture, [policy("policy_a", "latest-refresh"), policy("policy_b")]);
  assert.equal(fixture.render().policies.form.tenantId, "draft");
  fixture.render().policies.discard();
  assert.equal(fixture.render().policies.form.tenantId, "latest-refresh");
  assert.equal(fixture.render().policies.dirty, false);
});

for (const outcome of ["save", "discard"]) {
  test(`typing the original value after dirty hydration remains unsaved until ${outcome}`, async () => {
    const fixture = ready();
    change(fixture, { tenantId: "draft" });
    const form = fixture.render().policies.form;
    const refreshed = [policy("policy_a", "server"), policy("policy_b")];
    hydrate(fixture, refreshed);
    assert.deepEqual(fixture.render().policies.form, form);
    change(fixture, { tenantId: "default" });
    assert.equal(fixture.render().policies.dirty, true);
    hydrate(fixture, refreshed);
    assert.equal(fixture.render().policies.form.tenantId, "default");
    assert.equal(fixture.render().policies.dirty, true);
    if (outcome === "save") {
      const save = fixture.render().policies.save(event);
      assert.equal(JSON.parse(fixture.requests[0].init.body).tenantId, "default");
      fixture.requests[0].resolve(policy("policy_a"));
      await save;
      assert.equal(fixture.render().policies.form.tenantId, "default");
    } else {
      fixture.render().policies.discard();
      assert.equal(fixture.render().policies.form.tenantId, "server");
    }
    assert.equal(fixture.render().policies.dirty, false);
  });
}

for (const outcome of ["lost ACK", "successful ACK with later edit"]) {
  test(`policy edit-back intent survives ${outcome}, equal and changed reads until its next Save ACK`, async () => {
    const fixture = ready();
    change(fixture, { tenantId: "submitted" });
    const first = fixture.render().policies.save(event);
    change(fixture, { tenantId: "default" });
    const committed = { ...policy("policy_a", "submitted"), monthlyBudgetMicros: 25_000_000 };
    if (outcome === "lost ACK") fixture.requests[0].reject(new Error("response lost"));
    else fixture.requests[0].resolve(committed);
    await first;
    for (const tenantId of ["submitted", "default", "submitted"]) {
      hydrate(fixture, [{ ...committed, tenantId, enabled: false }]);
      assert.equal(fixture.render().policies.form.tenantId, "default");
      assert.equal(fixture.render().policies.form.enabled, false);
      assert.equal(fixture.render().policies.form.monthlyBudgetMicros, "25");
      assert.equal(fixture.render().policies.dirty, tenantId !== "default");
    }
    const retry = fixture.render().policies.save(event);
    const body = JSON.parse(fixture.requests[1].init.body);
    assert.equal(body.tenantId, "default");
    assert.equal(body.enabled, false);
    assert.equal(body.monthlyBudgetMicros, 25_000_000);
    fixture.requests[1].resolve({ ...committed, tenantId: "default", enabled: false });
    await retry;
    hydrate(fixture, [{ ...committed, tenantId: "later-server", monthlyBudgetMicros: 40_000_000 }]);
    assert.equal(fixture.render().policies.form.tenantId, "later-server");
    assert.equal(fixture.render().policies.form.monthlyBudgetMicros, "40");
    assert.equal(fixture.render().policies.dirty, false);
  });
}

test("Save retires only submitted fields and keeps later equal-valued intent through reporting", async () => {
  const fixture = ready();
  change(fixture, { tenantId: "submitted", monthlyBudgetMicros: "25" });
  const save = fixture.render().policies.save(event);
  change(fixture, { monthlyBudgetMicros: "25" });
  const committed = { ...policy("policy_a", "submitted"), monthlyBudgetMicros: 25_000_000 };
  fixture.requests[0].resolve(committed);
  await save;
  hydrate(fixture, [committed]);
  assert.equal(fixture.render().policies.dirty, false);
  hydrate(fixture, [{ ...committed, tenantId: "server-after-save", monthlyBudgetMicros: 40_000_000 }]);
  assert.equal(fixture.render().policies.form.tenantId, "server-after-save");
  assert.equal(fixture.render().policies.form.monthlyBudgetMicros, "25");
  assert.equal(fixture.render().policies.dirty, true);
});

for (const outcome of ["success", "failure"]) {
  test(`Disable ${outcome} retires only its acknowledged enabled intent`, async () => {
    const fixture = ready();
    change(fixture, { tenantId: "default", enabled: true });
    const disable = fixture.render().policies.revoke("policy_a");
    if (outcome === "success") fixture.requests[0].resolve({ ...policy("policy_a"), enabled: false });
    else fixture.requests[0].reject(new Error("response lost"));
    await disable;
    hydrate(fixture, [{ ...policy("policy_a"), enabled: outcome !== "success" }]);
    assert.equal(fixture.render().policies.dirty, false);
    hydrate(fixture, [{ ...policy("policy_a", "server"), enabled: outcome === "success" }]);
    assert.equal(fixture.render().policies.form.tenantId, "default");
    assert.equal(fixture.render().policies.form.enabled, true);
    const save = fixture.render().policies.save(event);
    assert.equal(JSON.parse(fixture.requests[1].init.body).tenantId, "default");
    assert.equal(JSON.parse(fixture.requests[1].init.body).enabled, true);
    fixture.requests[1].resolve(policy("policy_a"));
    await save;
  });
}

test("replacement ACK retains its field marks through equal reads and Discard retires them", async () => {
  const fixture = ready();
  change(fixture, { tenantId: "submitted", monthlyBudgetMicros: "25" });
  const save = fixture.render().policies.save(event);
  fixture.render().policies.edit(policy("policy_b"));
  fixture.render().policies.edit(policy("policy_a"));
  change(fixture, { tenantId: "default" });
  const committed = { ...policy("policy_a", "submitted"), monthlyBudgetMicros: 25_000_000 };
  fixture.requests[0].resolve(committed);
  await save;
  hydrate(fixture, [{ ...committed, tenantId: "default" }]);
  assert.equal(fixture.render().policies.dirty, false);
  hydrate(fixture, [committed]);
  assert.equal(fixture.render().policies.form.tenantId, "default");
  assert.equal(fixture.render().policies.form.monthlyBudgetMicros, "25");
  fixture.render().policies.discard();
  hydrate(fixture, [{ ...committed, tenantId: "after-discard" }]);
  assert.equal(fixture.render().policies.form.tenantId, "after-discard");
  assert.equal(fixture.render().policies.dirty, false);
});

for (const wildcard of [false, true]) {
  test(`coupled ${wildcard ? "wildcard" : "explicit"} provider intent survives equal reporting without freezing untouched fields`, async () => {
    const fixture = mount();
    fixture.providers = ["provider_a", "provider_b"].map((id) => ({ id }));
    const original = { ...policy("policy_a"), providers: wildcard ? [] : ["provider_a"] };
    hydrate(fixture, [original]);
    fixture.render().policies.setProviderGroup(["provider_a"], true);
    hydrate(fixture, [original]);
    assert.equal(fixture.render().policies.dirty, false);
    hydrate(fixture, [{ ...original, providers: ["provider_b"], enabled: false, monthlyBudgetMicros: 25_000_000 }]);
    const form = fixture.render().policies.form;
    assert.deepEqual(form.providers, original.providers);
    assert.equal(form.allProviders, wildcard);
    assert.equal(form.enabled, false);
    assert.equal(form.monthlyBudgetMicros, "25");
    const save = fixture.render().policies.save(event);
    const body = JSON.parse(fixture.requests[0].init.body);
    assert.deepEqual(body.providers, original.providers);
    assert.equal(body.allProviders, wildcard);
    fixture.requests[0].resolve({ ...original, enabled: false, monthlyBudgetMicros: 25_000_000 });
    await save;
    hydrate(fixture, [{ ...original, providers: ["provider_b"] }]);
    assert.deepEqual(fixture.render().policies.form.providers, ["provider_b"]);
    assert.equal(fixture.render().policies.form.allProviders, false);
  });
}

test("a refreshed row matching the draft becomes clean, then typing its former value becomes dirty", () => {
  const fixture = ready();
  change(fixture, { tenantId: "server" });
  const form = fixture.render().policies.form;
  hydrate(fixture, [policy("policy_a", "server")]);
  assert.deepEqual(fixture.render().policies.form, form);
  assert.equal(fixture.render().policies.dirty, false);
  change(fixture, { tenantId: "default" });
  assert.equal(fixture.render().policies.dirty, true);
  hydrate(fixture, [policy("policy_a", "server")]);
  assert.equal(fixture.render().policies.form.tenantId, "default");
  assert.equal(fixture.render().policies.dirty, true);
});

for (const dirty of [false, true]) {
  test(`a missing selected row retains its comparison baseline and ${dirty ? "dirty" : "clean"} reappearance ownership`, () => {
    const fixture = ready();
    change(fixture, { tenantId: "draft" });
    hydrate(fixture, [policy("policy_b", "unrelated")]);
    assert.equal(fixture.render().policies.missing, true);
    change(fixture, { tenantId: "default" });
    assert.equal(fixture.render().policies.dirty, false);
    if (dirty) change(fixture, { tenantId: "draft" });
    hydrate(fixture, [policy("policy_b", "unrelated"), policy("policy_a", "server")]);
    assert.equal(fixture.render().policies.selectedId, "policy_a");
    assert.equal(fixture.render().policies.form.tenantId, dirty ? "draft" : "default");
    change(fixture, { tenantId: "default" });
    assert.equal(fixture.render().policies.dirty, true);
    hydrate(fixture, [policy("policy_a", "server")]);
    assert.equal(fixture.render().policies.form.tenantId, "default");
  });
}

test("a New draft never adopts a refreshed row with the same typed policy ID", async () => {
  const fixture = ready();
  fixture.render().policies.startNew();
  change(fixture, { policyId: "policy_new", tenantId: "new-draft", allProviders: true });
  const form = fixture.render().policies.form;
  hydrate(fixture, [policy("policy_new", "new-draft")]);
  assert.equal(fixture.render().policies.form, form);
  assert.equal(fixture.render().policies.selectedId, "");
  assert.equal(fixture.render().policies.dirty, true);
  await fixture.render().policies.save(event);
  assert.match(fixture.render().policies.error, /already exists/);
  assert.equal(fixture.requests.length, 0);
});

test("rejected pre-write and during-write snapshots cannot rebase a later draft", async () => {
  const fixture = ready();
  const before = fixture.render().captureHydration();
  change(fixture, { tenantId: "submitted" });
  const save = fixture.render().policies.save(event);
  const during = fixture.render().captureHydration();
  change(fixture, { tenantId: "later" });
  for (const snapshot of [before, during]) fixture.render().hydrate([policy("policy_a", "later")], session, snapshot);
  assert.equal(fixture.render().policies.dirty, true);
  change(fixture, { tenantId: "default" });
  assert.equal(fixture.render().policies.dirty, false);
  fixture.requests[0].resolve(policy("policy_a", "committed"));
  await save;
  assert.equal(fixture.render().policies.dirty, true);
  for (const snapshot of [before, during]) fixture.render().hydrate([policy("policy_a")], session, snapshot);
  assert.equal(fixture.render().policies.dirty, true);
  hydrate(fixture, [policy("policy_a", "committed")]);
  assert.equal(fixture.render().policies.form.tenantId, "default");
  assert.equal(fixture.render().policies.dirty, true);
});

for (const destination of ["policy_b", "new", "same"]) {
  test(`a held policy A save commits its server response without replacing the ${destination} draft`, async () => {
    const fixture = ready();
    change(fixture, { tenantId: "submitted" });
    const operation = fixture.render().policies.save(event);
    if (destination === "policy_b") fixture.render().policies.edit(policy("policy_b"));
    if (destination === "new") fixture.render().policies.startNew();
    change(fixture, { tenantId: "later-edit" });
    fixture.requests[0].resolve(policy("policy_a", "canonical-response"));
    await operation;
    const current = fixture.render().policies;
    assert.equal(current.form.tenantId, "later-edit");
    assert.equal(current.selectedId, destination === "same" ? "policy_a" : destination === "new" ? "" : destination);
    assert.equal(current.dirty, true);
    assert.equal(current.items.find((item) => item.policyId === "policy_a").tenantId, "canonical-response");
    assert.equal(current.busy, false);
    assert.equal(fixture.refreshes, 1); // The held refresh does not own mutation admission.
  });
}

for (const action of ["save", "disable"]) {
  for (const replacement of ["clean reselection", "dirty reselection", "roundtrip reselection", "discard", "edited discard"]) {
    test(`${action} reconciles the ${replacement} replacement draft without rolling back its next save`, async () => {
      const fixture = ready();
      change(fixture, { tenantId: "submitted", ...(action === "save" ? { enabled: false, monthlyBudgetMicros: "25" } : {}) });
      const operation = action === "save" ? fixture.render().policies.save(event) : fixture.render().policies.revoke("policy_a");
      if (replacement.includes("reselection")) {
        fixture.render().policies.edit(policy("policy_b"));
        fixture.render().policies.edit(policy("policy_a"));
      } else fixture.render().policies.discard();
      const dirty = replacement === "dirty reselection" || replacement === "edited discard";
      if (dirty) change(fixture, { tenantId: "later-draft" });
      if (replacement === "roundtrip reselection") {
        change(fixture, { tenantId: "temporary" });
        change(fixture, { tenantId: "default" });
      }
      assert.equal(fixture.render().policies.dirty, dirty);
      const canonical = { ...policy("policy_a", action === "save" ? "canonical" : "default"), enabled: false, ...(action === "save" ? { monthlyBudgetMicros: 25_000_000 } : {}) };
      fixture.requests[0].resolve(canonical);
      await operation;
      const expectedTenant = replacement === "roundtrip reselection" ? "default" : dirty ? "later-draft" : canonical.tenantId;
      assert.deepEqual(fixture.render().policies.selected, canonical);
      assert.equal(fixture.render().policies.form.tenantId, expectedTenant);
      assert.equal(fixture.render().policies.form.enabled, canonical.enabled);
      assert.equal(fixture.render().policies.form.monthlyBudgetMicros, action === "save" ? "25" : "");
      assert.equal(fixture.render().policies.dirty, expectedTenant !== canonical.tenantId);
      hydrate(fixture, [canonical, policy("policy_b")]);
      assert.equal(fixture.render().policies.form.tenantId, expectedTenant);
      const nextSave = fixture.render().policies.save(event);
      const payload = JSON.parse(fixture.requests[1].init.body);
      assert.equal(payload.tenantId, expectedTenant);
      assert.equal(payload.enabled, canonical.enabled);
      assert.equal(payload.monthlyBudgetMicros, canonical.monthlyBudgetMicros ?? null);
      fixture.requests[1].resolve({ ...canonical, tenantId: expectedTenant });
      await nextSave;
    });
  }
}

for (const roundtrip of [false, true]) {
  test(`a dirty replacement preserves an explicit enabled ${roundtrip ? "roundtrip" : "edit"} and adopts its saved budget`, async () => {
    const fixture = ready();
    change(fixture, { enabled: false, monthlyBudgetMicros: "25" });
    const operation = fixture.render().policies.save(event);
    fixture.render().policies.edit(policy("policy_b"));
    fixture.render().policies.edit(policy("policy_a"));
    change(fixture, { tenantId: "later-tenant", enabled: false });
    if (roundtrip) change(fixture, { enabled: true });
    const canonical = { ...policy("policy_a"), enabled: false, monthlyBudgetMicros: 25_000_000 };
    fixture.requests[0].resolve(canonical);
    await operation;
    assert.equal(fixture.render().policies.form.enabled, roundtrip);
    assert.equal(fixture.render().policies.form.monthlyBudgetMicros, "25");
    assert.equal(fixture.render().policies.form.tenantId, "later-tenant");
    const nextSave = fixture.render().policies.save(event);
    const payload = JSON.parse(fixture.requests[1].init.body);
    assert.equal(payload.enabled, roundtrip);
    assert.equal(payload.monthlyBudgetMicros, 25_000_000);
    assert.equal(payload.tenantId, "later-tenant");
    fixture.requests[1].resolve({ ...canonical, enabled: roundtrip, tenantId: "later-tenant" });
    await nextSave;
    assert.equal(fixture.render().policies.dirty, false);
  });
}

for (const unchanged of [false, true]) {
  test(`a ${unchanged ? "fully unchanged" : "role-changing"} sandbox preset owns all five fields through replacement ACK and the next PUT`, async () => {
    const fixture = mount();
    fixture.providers = ["openai", "openrouter", "anthropic"].map((id) => ({ id }));
    const original = { ...policy("policy_a"), tokenRole: unchanged ? "sandbox" : "service", monthlyBudgetMicros: 5_000_000, requestCostMicros: 500, providers: ["openai", "openrouter"] };
    hydrate(fixture, [original, policy("policy_b")]);
    change(fixture, { enabled: false, monthlyBudgetMicros: "25", requestCostDollars: "0.0009", tokenRole: "ops", providers: ["anthropic"], retainRequestContent: true });
    const operation = fixture.render().policies.save(event);
    const submitted = JSON.parse(fixture.requests[0].init.body);
    const { allProviders, ...canonical } = submitted;
    assert.equal(allProviders, false);
    fixture.render().policies.edit(policy("policy_b"));
    fixture.render().policies.edit(original);
    fixture.render().policies.applyPreset("sandbox");
    assert.equal(fixture.render().policies.dirty, !unchanged);
    fixture.requests[0].resolve(canonical);
    await operation;
    const form = fixture.render().policies.form;
    assert.deepEqual([form.tokenRole, form.monthlyBudgetMicros, form.requestCostDollars, form.providers, form.allProviders], ["sandbox", "5", "0.0005", ["openai", "openrouter"], false]);
    assert.equal(form.enabled, false);
    assert.equal(form.retainRequestContent, true);
    assert.equal(fixture.render().policies.dirty, true);
    const nextSave = fixture.render().policies.save(event);
    const payload = JSON.parse(fixture.requests[1].init.body);
    assert.deepEqual(payload, { ...submitted, tokenRole: "sandbox", monthlyBudgetMicros: 5_000_000, requestCostMicros: 500, providers: ["openai", "openrouter"], allProviders: false });
    fixture.requests[1].resolve({ ...canonical, ...payload });
    await nextSave;
    assert.equal(fixture.render().policies.dirty, false);
  });
}

test("sequential partial updates read the current draft before rerender and an empty patch leaves ACK ownership unchanged", async () => {
  const fixture = ready(), owner = fixture.render().policies;
  owner.setForm({ tenantId: "first" });
  owner.setForm({ enabled: false });
  owner.setForm((current) => ({ monthlyBudgetMicros: current.tenantId === "first" && !current.enabled ? "5" : "99" }));
  const operation = owner.save(event);
  const submitted = JSON.parse(fixture.requests[0].init.body);
  assert.deepEqual([submitted.tenantId, submitted.enabled, submitted.monthlyBudgetMicros], ["first", false, 5_000_000]);
  owner.setForm({});
  const { allProviders, ...canonical } = { ...submitted, tenantId: "server" };
  assert.equal(allProviders, true);
  fixture.requests[0].resolve(canonical);
  await operation;
  assert.equal(fixture.render().policies.form.tenantId, "server");
  assert.equal(fixture.render().policies.dirty, false);
});

for (const action of ["toggle", "group", "catalog"]) {
  for (const wildcard of [false, true]) {
    test(`${action} keeps its coupled provider intent after repeated actions on ${wildcard ? "wildcard" : "explicit"} scope`, async () => {
      const fixture = mount(), navigated = [];
      fixture.providers = ["provider_a", "provider_b", "provider_c"].map((id) => ({ id }));
      const original = { ...policy("policy_a"), providers: wildcard ? [] : ["provider_a"] };
      hydrate(fixture, [original, policy("policy_b")]);
      change(fixture, { enabled: false, monthlyBudgetMicros: "25", allProviders: !wildcard, providers: wildcard ? ["provider_b"] : [] });
      const operation = fixture.render().policies.save(event);
      const submitted = JSON.parse(fixture.requests[0].init.body);
      const { allProviders, ...canonical } = submitted;
      assert.equal(allProviders, !wildcard);
      fixture.render().policies.edit(policy("policy_b"));
      fixture.render().policies.edit(original);
      const owner = fixture.render().policies;
      for (let repeat = 0; repeat < 2; repeat += 1) {
        if (action === "toggle") owner.toggleProvider("provider_b");
        if (action === "group") owner.setProviderGroup(["provider_a"], true);
        if (action === "catalog") catalogAdd(
          (patch) => { navigated.push("draft"); owner.setForm(patch); },
          (tab) => navigated.push(`tab:${tab}`),
          (view) => navigated.push(`view:${view}`),
          { provider: "provider_b" },
        );
      }
      const expectedWildcard = wildcard && action !== "toggle";
      const expectedProviders = expectedWildcard ? [] : wildcard ? ["provider_a", "provider_b", "provider_c"] : action === "catalog" ? ["provider_a", "provider_b"] : ["provider_a"];
      fixture.requests[0].resolve(canonical);
      await operation;
      const form = fixture.render().policies.form;
      assert.deepEqual(form.providers, expectedProviders);
      assert.equal(form.allProviders, expectedWildcard);
      assert.equal(form.enabled, false);
      assert.equal(form.monthlyBudgetMicros, "25");
      if (action === "catalog") assert.deepEqual(navigated, ["draft", "tab:policies", "view:policies", "draft", "tab:policies", "view:policies"]);
      const nextSave = fixture.render().policies.save(event);
      const payload = JSON.parse(fixture.requests[1].init.body);
      assert.deepEqual(payload, { ...submitted, providers: expectedProviders, allProviders: expectedWildcard });
      fixture.requests[1].resolve({ ...canonical, providers: expectedProviders });
      await nextSave;
      assert.equal(fixture.render().policies.dirty, false);
    });
  }
}

for (const laterStickiness of [false, true]) {
  test(`threshold selection records its paired stickiness edit through a held save${laterStickiness ? " and preserves a later explicit stickiness choice" : ""}`, async () => {
    const fixture = ready();
    change(fixture, { enabled: false, monthlyBudgetMicros: "25", grantStickiness: "identity" });
    const operation = fixture.render().policies.save(event);
    const submitted = JSON.parse(fixture.requests[0].init.body);
    const { allProviders, ...canonical } = submitted;
    assert.equal(allProviders, true);
    fixture.render().policies.edit(policy("policy_b"));
    fixture.render().policies.edit(policy("policy_a"));
    change(fixture, { grantStrategy: "threshold" });
    assert.equal(fixture.render().policies.form.grantStickiness, "none");
    if (laterStickiness) change(fixture, { grantStickiness: "session" });
    fixture.requests[0].resolve(canonical);
    await operation;
    const expectedStickiness = laterStickiness ? "session" : "none";
    assert.equal(fixture.render().policies.form.grantStrategy, "threshold");
    assert.equal(fixture.render().policies.form.grantStickiness, expectedStickiness);
    assert.equal(fixture.render().policies.form.enabled, false);
    assert.equal(fixture.render().policies.form.monthlyBudgetMicros, "25");
    // A later explicit choice remains visible; the operator can select a compatible strategy.
    if (laterStickiness) change(fixture, { grantStrategy: "priority" });
    const nextSave = fixture.render().policies.save(event);
    const payload = JSON.parse(fixture.requests[1].init.body);
    assert.deepEqual(payload, { ...submitted, grantRouting: { ...canonical.grantRouting, strategy: laterStickiness ? "priority" : "threshold", stickiness: expectedStickiness } });
    fixture.requests[1].resolve({ ...canonical, grantRouting: payload.grantRouting });
    await nextSave;
    assert.equal(fixture.render().policies.dirty, false);
  });
}

test("replacement field roundtrips preserve arrays, booleans and text without restoring other stale fields", async () => {
  const fixture = mount(), original = { ...policy("policy_a"), monthlyBudgetMicros: 5_000_000, providers: ["provider_a"] };
  fixture.providers = [{ id: "provider_a" }, { id: "provider_b" }];
  hydrate(fixture, [original, policy("policy_b")]);
  change(fixture, { enabled: false, monthlyBudgetMicros: "25", providers: ["provider_b"], retainRequestContent: true, grantStrategy: "least_used", requestCostDollars: "0.000009", grantFailover: false });
  const operation = fixture.render().policies.save(event);
  const { allProviders, ...canonical } = JSON.parse(fixture.requests[0].init.body);
  assert.equal(allProviders, false);
  fixture.render().policies.edit(policy("policy_b"));
  fixture.render().policies.edit(original);
  change(fixture, { tenantId: "later-tenant", monthlyBudgetMicros: "10", providers: ["provider_b"], retainRequestContent: true, grantStrategy: "round_robin" });
  change(fixture, { monthlyBudgetMicros: "5", providers: ["provider_a"], retainRequestContent: false, grantStrategy: "priority" });
  fixture.requests[0].resolve(canonical);
  await operation;
  const expected = { enabled: false, tenantId: "later-tenant", monthlyBudgetMicros: "5", providers: ["provider_a"], retainRequestContent: false, grantStrategy: "priority", requestCostDollars: "0.000009", grantFailover: false };
  for (const [field, value] of Object.entries(expected)) assert.deepEqual(fixture.render().policies.form[field], value, field);
  const nextSave = fixture.render().policies.save(event);
  const payload = JSON.parse(fixture.requests[1].init.body);
  assert.deepEqual(payload, { ...canonical, allProviders: false, tenantId: "later-tenant", monthlyBudgetMicros: 5_000_000, providers: ["provider_a"], retainRequestContent: false, grantRouting: { ...canonical.grantRouting, strategy: "priority" } });
  fixture.requests[1].resolve(payload);
  await nextSave;
  assert.equal(fixture.render().policies.dirty, false);
});

test("Disable preserves a newer enabled roundtrip in a reselected replacement draft", async () => {
  const fixture = ready();
  const operation = fixture.render().policies.revoke("policy_a");
  fixture.render().policies.edit(policy("policy_b"));
  fixture.render().policies.edit(policy("policy_a"));
  change(fixture, { enabled: false });
  change(fixture, { enabled: true });
  assert.equal(fixture.render().policies.dirty, false);
  const canonical = { ...policy("policy_a"), enabled: false };
  fixture.requests[0].resolve(canonical);
  await operation;
  assert.equal(fixture.render().policies.form.enabled, true);
  assert.equal(fixture.render().policies.dirty, true);
  hydrate(fixture, [canonical, policy("policy_b")]);
  assert.equal(fixture.render().policies.form.enabled, true);
  const nextSave = fixture.render().policies.save(event);
  assert.equal(JSON.parse(fixture.requests[1].init.body).enabled, true);
  fixture.requests[1].resolve(policy("policy_a"));
  await nextSave;
});

test("pre-write and during-write bootstrap snapshots cannot replace a committed row", async () => {
  const fixture = ready();
  const before = fixture.render().captureHydration();
  change(fixture, { tenantId: "submitted" });
  const operation = fixture.render().policies.save(event);
  const during = fixture.render().captureHydration();
  assert.equal(during, null);
  fixture.requests[0].resolve(policy("policy_a", "committed"));
  await operation;
  for (const snapshot of [before, during]) fixture.render().hydrate([policy("policy_a", "old")], session, snapshot);
  assert.equal(fixture.render().policies.form.tenantId, "committed");
  assert.equal(fixture.render().policies.selected.tenantId, "committed");
  hydrate(fixture, [policy("policy_a", "current")]);
  assert.equal(fixture.render().policies.form.tenantId, "current");
});

test("synchronous admission sends one write and a failed save keeps its draft for retry", async () => {
  const fixture = ready();
  change(fixture, { tenantId: "retry-me" });
  const hook = fixture.render();
  const first = hook.policies.save(event), duplicate = hook.policies.save(event);
  assert.equal(fixture.requests.length, 1);
  fixture.requests[0].reject(new Error("write unavailable"));
  await Promise.all([first, duplicate]);
  assert.equal(fixture.render().policies.form.tenantId, "retry-me");
  assert.equal(fixture.render().policies.dirty, true);
  assert.equal(fixture.render().policies.error, "write unavailable");
  assert.equal(fixture.render().policies.busy, false);
  const retry = fixture.render().policies.save(event);
  fixture.requests[1].resolve(policy("policy_a", "retry-me"));
  await retry;
  assert.equal(fixture.render().policies.error, "");
  assert.equal(fixture.render().policies.dirty, false);
});

for (const policyId of ["error_budget", "invalid_policy"]) {
  for (const action of ["save", "disable"]) {
    test(`${action} presents success for keyword policy ID ${policyId} before refresh settles`, async () => {
      const fixture = mount();
      hydrate(fixture, [policy(policyId)]);
      const operation = action === "save" ? fixture.render().policies.save(event) : fixture.render().policies.revoke(policyId);
      assert.equal(consoleStatusPresentation(fixture.statuses.at(-1), false).tone, "pending");
      const committed = { ...policy(policyId), enabled: action === "save" };
      fixture.requests[0].resolve(committed);
      await operation;
      assert.deepEqual(fixture.render().policies.selected, committed);
      assert.equal(fixture.render().policies.busy, false);
      assert.equal(fixture.render().policies.error, "");
      assert.equal(fixture.refreshes, 1); // Refresh stays unresolved in this fixture.
      assert.deepEqual(consoleStatusPresentation(fixture.statuses.at(-1), false), { tone: "success", label: "Connected", showBar: false });
      assert.equal(fixture.statuses.at(-1), action === "save" ? "saved policy" : "disabled policy");
    });
  }
}

for (const [policyId, message] of [["ready_policy", "policy unavailable"], ["saved_policy", "connected"]]) {
  for (const action of ["save", "disable"]) {
    test(`${action} rejection for ${policyId} stays visible after a later edit`, async () => {
      const fixture = mount();
      hydrate(fixture, [policy(policyId)]);
      const operation = action === "save" ? fixture.render().policies.save(event) : fixture.render().policies.revoke(policyId);
      change(fixture, { tenantId: "later-draft" });
      fixture.requests[0].reject(new Error(message));
      await operation;
      const current = fixture.render().policies;
      assert.equal(current.form.tenantId, "later-draft");
      assert.equal(current.dirty, true);
      assert.equal(current.error, "");
      assert.equal(current.busy, false);
      assert.equal(current.selected.tenantId, "default");
      assert.equal(fixture.requests.length, 1);
      assert.equal(fixture.refreshes, 0);
      const status = fixture.statuses.at(-1);
      assert.deepEqual(consoleStatusPresentation(status, false), { tone: "error", label: "Needs attention", showBar: true });
      assert.ok(status.includes(action) && status.includes(policyId) && status.includes(message));
    });
  }
}

test("an old selection's failed save cannot attach its error to the new draft", async () => {
  const fixture = ready();
  const operation = fixture.render().policies.save(event);
  fixture.render().policies.edit(policy("policy_b"));
  change(fixture, { tenantId: "keep-b" });
  fixture.requests[0].reject(new Error("A failed"));
  await operation;
  assert.equal(fixture.render().policies.error, "");
  assert.equal(fixture.render().policies.form.tenantId, "keep-b");
  assert.match(fixture.statuses.at(-1), /policy_a.*A failed/);
});

test("a deleted selected policy stays selected and cannot be silently recreated", async () => {
  const fixture = ready();
  change(fixture, { tenantId: "preserved" });
  hydrate(fixture, [policy("policy_b")]);
  let current = fixture.render().policies;
  assert.equal(current.selectedId, "policy_a");
  assert.equal(current.missing, true);
  assert.equal(current.form.tenantId, "preserved");
  await current.save(event);
  assert.equal(fixture.requests.length, 0);
  assert.match(fixture.render().policies.error, /no longer available/);
  fixture.render().policies.discard();
  assert.equal(fixture.render().policies.missing, true);
  fixture.render().policies.startNew();
  current = fixture.render().policies;
  assert.equal(current.missing, false);
  assert.equal(current.selectedId, "");
});

test("policy selection reports acceptance before navigation and preserves same or cancelled drafts", () => {
  const fixture = ready();
  change(fixture, { tenantId: "keep-a" });
  const draft = fixture.render().policies.form;
  assert.equal(fixture.render().policies.edit(policy("policy_a")), true);
  assert.equal(fixture.confirmations, 0);
  assert.equal(fixture.render().policies.form, draft);
  fixture.acceptDiscard = false;
  assert.equal(fixture.render().policies.edit(policy("policy_b")), false);
  assert.equal(fixture.confirmations, 1);
  assert.equal(fixture.render().policies.form, draft);
  assert.equal(fixture.render().policies.selectedId, "policy_a");
  fixture.acceptDiscard = true;
  assert.equal(fixture.render().policies.edit(policy("policy_b")), true);
  assert.equal(fixture.confirmations, 2);
  assert.equal(fixture.render().policies.selectedId, "policy_b");
  assert.equal(fixture.render().policies.dirty, false);
  assert.deepEqual(fixture.requests, []);
});

test("New and selection ask only for actual changes, and cancelled discard preserves the draft", () => {
  const fixture = ready();
  change(fixture, { tenantId: "temporary" });
  fixture.acceptDiscard = false;
  fixture.render().policies.edit(policy("policy_b"));
  fixture.render().policies.startNew();
  assert.equal(fixture.confirmations, 2);
  assert.equal(fixture.render().policies.form.tenantId, "temporary");
  change(fixture, { tenantId: "default" });
  assert.equal(fixture.render().policies.dirty, false);
  fixture.render().policies.startNew();
  assert.equal(fixture.confirmations, 2);
  change(fixture, { policyId: "new_policy" });
  fixture.render().policies.discard();
  assert.equal(fixture.render().policies.form.policyId, "");
  hydrate(fixture, [policy("policy_a")]);
  assert.equal(fixture.render().policies.form.policyId, "");
});

test("demo save and disable update canonical rows without losing an unsaved draft", async () => {
  const fixture = mount(true);
  assert.equal(fixture.render().policies.ready, true);
  change(fixture, { tenantId: "demo-saved" });
  await fixture.render().policies.save(event);
  assert.equal(fixture.render().policies.selected.tenantId, "demo-saved");
  assert.equal(fixture.render().policies.dirty, false);
  change(fixture, { tenantId: "demo-unsaved" });
  await fixture.render().policies.revoke("policy_a");
  assert.equal(fixture.render().policies.selected.enabled, false);
  assert.equal(fixture.render().policies.form.tenantId, "demo-unsaved");
  fixture.render().policies.discard();
  assert.equal(fixture.render().policies.form.enabled, false);
  assert.equal(fixture.demoRows[0].enabled, false);
  assert.equal(fixture.requests.length, 0);
});

for (const demoMode of [false, true]) {
  test(`${demoMode ? "demo" : "authenticated"} tenant edit then Disable then Save keeps the policy disabled`, async () => {
    const fixture = demoMode ? mount(true) : ready();
    change(fixture, { tenantId: "keep-tenant-edit" });
    const disable = fixture.render().policies.revoke("policy_a");
    if (!demoMode) fixture.requests[0].resolve({ ...policy("policy_a"), enabled: false });
    await disable;
    assert.equal(fixture.render().policies.form.tenantId, "keep-tenant-edit");
    assert.equal(fixture.render().policies.form.enabled, false);
    assert.equal(fixture.render().policies.dirty, true);
    const save = fixture.render().policies.save(event);
    if (!demoMode) {
      const body = JSON.parse(fixture.requests[1].init.body);
      assert.equal(body.enabled, false);
      assert.equal(body.tenantId, "keep-tenant-edit");
      fixture.requests[1].resolve({ ...policy("policy_a", "keep-tenant-edit"), enabled: false });
    }
    await save;
    assert.equal(fixture.render().policies.selected.enabled, false);
    assert.equal(fixture.render().policies.selected.tenantId, "keep-tenant-edit");
    assert.equal(fixture.render().policies.dirty, false);
  });
}

test("Disable preserves a deliberately newer enabled-field round trip", async () => {
  const fixture = ready();
  const disable = fixture.render().policies.revoke("policy_a");
  change(fixture, { enabled: false });
  change(fixture, { enabled: true });
  fixture.requests[0].resolve({ ...policy("policy_a"), enabled: false });
  await disable;
  assert.equal(fixture.render().policies.form.enabled, true);
  assert.equal(fixture.render().policies.dirty, true);
  hydrate(fixture, [{ ...policy("policy_a"), enabled: false }]);
  assert.equal(fixture.render().policies.form.enabled, true);
  change(fixture, { enabled: false });
  assert.equal(fixture.render().policies.dirty, false);
});

test("typing the original baseline during a held save stays dirty against the committed baseline", async () => {
  const fixture = ready();
  change(fixture, { tenantId: "submitted-change" });
  const save = fixture.render().policies.save(event);
  change(fixture, { tenantId: "default" });
  assert.equal(fixture.render().policies.dirty, false);
  fixture.requests[0].resolve(policy("policy_a", "submitted-change"));
  await save;
  assert.equal(fixture.render().policies.form.tenantId, "default");
  assert.equal(fixture.render().policies.dirty, true);
  hydrate(fixture, [policy("policy_a", "submitted-change")]);
  assert.equal(fixture.render().policies.form.tenantId, "default");
  fixture.render().policies.discard();
  assert.equal(fixture.render().policies.form.tenantId, "submitted-change");
  assert.equal(fixture.render().policies.dirty, false);
});

test("a held create adopts its identity without losing later edits, so the next save updates it", async () => {
  const fixture = ready();
  fixture.render().policies.startNew();
  change(fixture, { policyId: "policy_new", allProviders: true, tenantId: "submitted" });
  const create = fixture.render().policies.save(event);
  change(fixture, { tenantId: "later-edit" });
  fixture.requests[0].resolve(policy("policy_new", "submitted"));
  await create;
  assert.equal(fixture.render().policies.selectedId, "policy_new");
  assert.equal(fixture.render().policies.form.tenantId, "later-edit");
  assert.equal(fixture.render().policies.dirty, true);
  const update = fixture.render().policies.save(event);
  assert.equal(fixture.requests.length, 2);
  assert.equal(fixture.requests[1].path, "/v1/admin/policies/policy_new");
  assert.equal(JSON.parse(fixture.requests[1].init.body).tenantId, "later-edit");
  fixture.requests[1].resolve(policy("policy_new", "later-edit"));
  await update;
  assert.equal(fixture.render().policies.dirty, false);
});

for (const destination of ["new incarnation", "other identity", "other selection"]) {
  test(`a held create cannot adopt the ${destination}`, async () => {
    const fixture = ready();
    fixture.render().policies.startNew();
    change(fixture, { policyId: "policy_new", allProviders: true, tenantId: "submitted" });
    const create = fixture.render().policies.save(event);
    if (destination === "new incarnation") fixture.render().policies.startNew();
    if (destination === "other selection") fixture.render().policies.edit(policy("policy_b"));
    change(fixture, { policyId: destination === "other selection" ? "policy_b" : destination === "other identity" ? "policy_other" : "policy_new", tenantId: "different-draft" });
    fixture.requests[0].resolve(policy("policy_new", "submitted"));
    await create;
    assert.equal(fixture.render().policies.selectedId, destination === "other selection" ? "policy_b" : "");
    assert.equal(fixture.render().policies.form.tenantId, "different-draft");
    assert.equal(fixture.render().policies.form.policyId, destination === "other selection" ? "policy_b" : destination === "other identity" ? "policy_other" : "policy_new");
  });
}

const event = { preventDefault() {} };
const session = { tenantId: "default", role: "admin", authenticated: true };
function policy(policyId, tenantId = "default") { return { policyId, tenantId, enabled: true, providers: [], retainRequestContent: false, grantRouting: { strategy: "priority", stickiness: "none", failover: true, staleState: "allow", staleAfterSeconds: 300, switchAtUsedPercent: 90, hysteresisPercent: 10, eligibleGrants: {} } }; }
function evaluate(source, name) { return new Function(`${stripTypeScriptTypes(source).replace("export const", "const")}\nreturn ${name};`)(); }
function change(fixture, value) { fixture.render().policies.setForm(value); }
function hydrate(fixture, rows) { const hook = fixture.render(); hook.hydrate(rows, session, hook.captureHydration()); }
function ready() { const fixture = mount(); hydrate(fixture, [policy("policy_a"), policy("policy_b")]); return fixture; }

test("an access-only session initializes unsaved policy retention from the configured default", () => {
  const fixture = mount(false, { ...session, accessView: { defaultRetentionEnabled: false } });
  assert.equal(fixture.render().policies.form.retainRequestContent, false);
});

function mount(demoMode = false, currentSession = session) {
  const slots = [], requests = [], statuses = [];
  let cursor = 0;
  const useState = (initial) => {
    const index = cursor++;
    if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
    return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
  };
  const useRef = (initial) => useState(() => ({ current: initial }))[0];
  const fixture = { requests, statuses, refreshes: 0, confirmations: 0, acceptDiscard: true, demoRows: [], providers: [] };
  const window = { confirm: () => { fixture.confirmations += 1; return fixture.acceptDiscard; } };
  const request = (_origin, path, init) => new Promise((resolve, reject) => requests.push({ path, init, resolve, reject }));
  const usePolicyAdmin = new Function("useState", "useRef", "window", "demo", "defaultPolicy", "rolePresets", "policyFormFromPolicy", "errorMessage", "knownPolicyProviders", "policyBudgetMicros", "optionalNumber", "parseEligibleGrants", "unique", "normalizeRequestCosts", "optionalRequestPriceMicros", "dollarInputFromMicros", "requestPricesMicros", `${hookSource}\nreturn usePolicyAdmin;`)(useState, useRef, window, { keys: [policy("policy_a")] }, defaultPolicy, rolePresets, policyFormFromPolicy, errorMessage, knownPolicyProviders, policyBudgetMicros, optionalNumber, parseEligibleGrants, unique, normalizeRequestCosts, optionalRequestPriceMicros, dollarInputFromMicros, requestPricesMicros);
  fixture.render = () => {
    cursor = 0;
    return usePolicyAdmin({ request, allowDemo: demoMode, gatewayOrigin: "https://console.example", session: currentSession, demoMode, providers: fixture.providers, credentials: [], routes: {}, setStatus: (status) => statuses.push(status), refresh: () => { fixture.refreshes += 1; return new Promise(() => {}); }, syncDemoAdmin: (rows) => { fixture.demoRows = rows; } });
  };
  return fixture;
}

test("model allowlist and pool visibility round-trip and preserve later field edits", async () => {
  const fixture = ready();
  change(fixture, { allModels: false, models: "anthropic/claude-opus-5-5, anthropic/claude-opus-5-5", poolStatus: "visible" });
  const save = fixture.render().policies.save(event);
  const submitted = JSON.parse(fixture.requests[0].init.body);
  assert.deepEqual(submitted.models, ["anthropic/claude-opus-5-5"]); assert.equal(submitted.poolStatus, "visible");
  change(fixture, { models: "anthropic/claude-sonnet-5", poolStatus: "hidden" });
  fixture.requests[0].resolve(submitted); await save;
  assert.equal(fixture.render().policies.form.models, "anthropic/claude-sonnet-5");
  assert.equal(fixture.render().policies.form.poolStatus, "hidden");
  change(fixture, { allModels: true });
  const reset = fixture.render().policies.save(event);
  const next = JSON.parse(fixture.requests[1].init.body);
  assert.equal(next.models, null); assert.equal(next.poolStatus, "hidden");
  fixture.requests[1].resolve(next); await reset;
});

test("capability prices survive an unrelated save and can be cleared", async () => {
  const fixture = ready();
  hydrate(fixture, [{ ...policy("policy_a"), requestCostMicros: 1000, requestCostsMicros: { "search.web": 1234567, "llm.responses": 0 } }]);
  assert.equal(fixture.render().policies.form.requestCostDollars, "0.001");
  assert.deepEqual(JSON.parse(fixture.render().policies.form.requestCostsDollars), { "search.web": 1.234567, "llm.responses": 0 });
  change(fixture, { tenantId: "later" });
  const save = fixture.render().policies.save(event);
  const submitted = JSON.parse(fixture.requests[0].init.body);
  assert.equal(submitted.requestCostMicros, 1000);
  assert.deepEqual(submitted.requestCostsMicros, { "search.web": 1234567, "llm.responses": 0 });
  fixture.requests[0].resolve(submitted); await save;
  change(fixture, { requestCostDollars: "", requestCostsDollars: "" });
  const clear = fixture.render().policies.save(event);
  const next = JSON.parse(fixture.requests[1].init.body);
  assert.equal(next.requestCostsMicros, null);
  assert.equal(next.requestCostMicros, null);
  fixture.requests[1].resolve(next); await clear;
});

test("dollar price edits submit integer microdollars and preserve explicit free prices", async () => {
  const fixture = ready();
  change(fixture, { requestCostDollars: "0.001", requestCostsDollars: '{"search.web":0.000001,"llm.responses":0}' });
  const save = fixture.render().policies.save(event);
  const submitted = JSON.parse(fixture.requests[0].init.body);
  assert.equal(submitted.requestCostMicros, 1000);
  assert.deepEqual(submitted.requestCostsMicros, { "search.web": 1, "llm.responses": 0 });
  assert.equal(Object.hasOwn(submitted, "requestCostDollars"), false);
  assert.equal(Object.hasOwn(submitted, "requestCostsDollars"), false);
  fixture.requests[0].resolve(submitted); await save;
  assert.equal(fixture.render().policies.form.requestCostDollars, "0.001");
  assert.equal(fixture.render().policies.dirty, false);
  change(fixture, { requestCostDollars: "0" });
  const free = fixture.render().policies.save(event);
  const next = JSON.parse(fixture.requests[1].init.body);
  assert.equal(next.requestCostMicros, 0);
  fixture.requests[1].resolve(next); await free;
});

for (const fields of [
  { requestCostDollars: "0.0000001" },
  { requestCostsDollars: '{"search.web":0.0000001}' },
]) {
  test(`sub-microdollar ${Object.keys(fields)[0]} never sends a policy mutation`, async () => {
    const fixture = ready();
    change(fixture, fields);
    await fixture.render().policies.save(event);
    assert.equal(fixture.requests.length, 0);
    assert.match(fixture.render().policies.error, /six decimal places/);
    assert.equal(fixture.render().policies.dirty, true);
  });
}
