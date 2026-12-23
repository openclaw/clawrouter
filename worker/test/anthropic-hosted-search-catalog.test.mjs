import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./managed-runtime-fixture.mjs";
import { putGrantCredentials } from "../grant-credentials.ts";

const id = "anthropic/claude-haiku-5-5", mythos = "anthropic/claude-mythos-5";
const nativePath = "/v1/native/anthropic/v1/messages";

async function setup(t) {
  const f = await fixture(t, { providerId: "anthropic", compiledProvider: true, fixed: null });
  f.env.ANTHROPIC_API_KEY = "synthetic-api-key";
  return f;
}

async function catalog(f, { monthlyBudgetMicros = null, providerLimit = null, ...policy } = {}) {
  await f.authority("/policies/put", { policyId: "fixture", policy: { ...f.policy, monthlyBudgetMicros, models: [id], ...policy } });
  await f.authority("/connections/put", { providerId: "anthropic", enabled: true, monthlyBudgetMicros: providerLimit });
  const response = await f.call("/v1/catalog", null);
  assert.equal(response.status, 200, await response.clone().text());
  const provider = (await response.json()).providers.find(provider => provider.id === "anthropic");
  assert.equal(f.sent.length, 0);
  return provider;
}

function native(provider, model = id) {
  return provider.offers.find(offer => offer.modelId === model && offer.routeKind === "native" && offer.transport === "http" && offer.route === nativePath);
}

test("only exact eligible Claude native offers carry the current policy's hosted-search verdict", async t => {
  const f = await setup(t);
  for (const [policy, verdict] of [
    [{}, "admitted"], [{ monthlyBudgetMicros: 100_000, budgetMode: "soft" }, "admitted"],
    [{ monthlyBudgetMicros: 100_000 }, "pricing_required"], [{ dailyBudgetMicros: 100_000 }, "pricing_required"],
    [{ weeklyBudgetMicros: 100_000 }, "pricing_required"], [{ providerLimit: 100_000 }, "pricing_required"],
    [{ monthlyBudgetMicros: 100_000, requestCostMicros: 7 }, "admitted"],
    [{ providerLimit: 100_000, requestCostsMicros: { "llm.messages": 0 } }, "admitted"],
  ]) {
    const provider = await catalog(f, policy), row = native(provider);
    assert.equal(row.eligible, true);
    assert.deepEqual(provider.models[0].nativeCapabilities.endpoints.messages.hostedTools, ["web_search"]);
    assert.deepEqual(row.hostedToolAdmission, { version: "clawrouter.hosted-tool-admission.v1", web_search: verdict });
    assert.ok(provider.offers.filter(other => other !== row).every(other => other.hostedToolAdmission === undefined));
  }
  for (const policy of [{ monthlyBudgetMicros: 0, budgetMode: "soft" }, { monthlyBudgetMicros: 1, requestCostMicros: 7 }, { models: [] }]) {
    const provider = await catalog(f, policy);
    assert.ok(provider.offers.every(offer => offer.hostedToolAdmission === undefined));
  }
});

test("Claude search cannot inherit incomplete pricing, unsupported products, missing keys or a manifest route", async t => {
  const f = await setup(t), endpoint = f.provider.endpoints.find(endpoint => endpoint.id === "messages");
  const model = f.provider.models.find(model => model.id === id), { toolPricing } = endpoint;
  delete endpoint.toolPricing;
  assert.notEqual(native(await catalog(f)).hostedToolAdmission?.web_search, "admitted");
  endpoint.toolPricing = toolPricing;
  model.endpointPricing = { messages: { pricing: null, pricing_ref: null } };
  assert.notEqual(native(await catalog(f, { budgetMode: "soft" })).hostedToolAdmission?.web_search, "admitted");
  delete model.endpointPricing;
  endpoint.native_proxy = false;
  assert.ok((await catalog(f)).offers.every(offer => offer.hostedToolAdmission === undefined));
  endpoint.native_proxy = true;
  delete f.env.ANTHROPIC_API_KEY;
  assert.ok((await catalog(f)).offers.every(offer => offer.hostedToolAdmission === undefined));
  await putGrantCredentials(f.env, "oauth/fixture/anthropic", { provider: "anthropic", kind: "subscription", enabled: true, accessToken: "synthetic-subscription", expiresAt: "2099-01-01T00:00:00.000Z", maintenance: { keepWarm: false } });
  const subscription = await catalog(f);
  assert.deepEqual(native(subscription).productOffers.map(offer => offer.productId), ["claude-subscription"]);
  assert.equal(native(subscription).hostedToolAdmission?.web_search, "admitted");
  const projected = await catalog(f, { models: [mythos] });
  assert.ok(projected.offers.every(offer => offer.hostedToolAdmission === undefined));
  f.provider.auth.grantTransports.subscription.endpointPaths.messages = "/elsewhere";
  assert.ok((await catalog(f)).offers.every(offer => offer.hostedToolAdmission === undefined));
});

test("API and subscription search verdicts follow the selected product's exact model list", async t => {
  const f = await setup(t);
  async function verify(product, count) {
    const provider = await catalog(f, { models: null });
    const rows = provider.offers.filter(offer => offer.hostedToolAdmission?.web_search === "admitted");
    assert.equal(rows.length, count);
    assert.deepEqual(rows.map(row => row.modelId).sort(), f.provider.products.find(p => p.id === product).offers.find(offer => offer.endpoint === "messages").models.slice().sort());
    for (const row of rows) {
      assert.equal(row.eligible, true); assert.equal(row.transport, "http"); assert.equal(row.routeKind, "native"); assert.equal(row.route, nativePath);
    }
  }
  await verify("platform-api", 14);
  await putGrantCredentials(f.env, "oauth/fixture/anthropic", { provider: "anthropic", kind: "subscription", enabled: true, accessToken: "synthetic-subscription", expiresAt: "2099-01-01T00:00:00.000Z", maintenance: { keepWarm: false } });
  await verify("claude-subscription", 13);
});

test("Claude hosted search requires a known budget observation and sourced model facts", async t => {
  const f = await setup(t), model = f.provider.models.find(model => model.id === id);
  delete f.env.BUDGET_LEDGER;
  assert.ok((await catalog(f, { budgetMode: "soft", monthlyBudgetMicros: 100_000 })).offers.every(offer => offer.hostedToolAdmission === undefined));
  for (const sources of [[], {}, ["https://example.org"]]) {
    model.nativeCapabilities.endpoints.messages.sources = sources;
    const provider = await catalog(f);
    assert.equal(provider.models[0].nativeCapabilities.endpoints.messages.hostedTools, undefined);
    assert.ok(provider.offers.every(offer => offer.hostedToolAdmission === undefined));
  }
});
