import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./managed-runtime-fixture.mjs";
import { putGrantCredentials } from "../grant-credentials.ts";

const id = "anthropic/claude-haiku-5-5", mythos = "anthropic/claude-mythos-5";
const nativePath = "/v1/native/anthropic/v1/messages";
const webTools = ["web_search", "web_fetch"];
const searchSource = "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool";
const fetchSource = "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool";
const admissionVersion = "clawrouter.hosted-tool-admission.v1";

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
  const result = await response.json();
  assert.equal(result.scope.credentialId, "fixture");
  const provider = result.providers.find(provider => provider.id === "anthropic");
  assert.equal(f.sent.length, 0);
  return provider;
}

function native(provider, model = id) {
  return provider.offers.find(offer => offer.modelId === model && offer.routeKind === "native" && offer.transport === "http" && offer.route === nativePath);
}

test("only eligible native Claude Messages offers carry the authenticated policy's per-tool verdicts", async t => {
  const f = await setup(t);
  assert.equal((await f.call("/v1/catalog", null, { headers: { authorization: "" } })).status, 401);
  for (const [policy, verdict] of [
    [{}, "admitted"], [{ monthlyBudgetMicros: 100_000, budgetMode: "soft" }, "admitted"],
    [{ monthlyBudgetMicros: 100_000 }, "pricing_required"], [{ dailyBudgetMicros: 100_000 }, "pricing_required"],
    [{ weeklyBudgetMicros: 100_000 }, "pricing_required"], [{ providerLimit: 100_000 }, "pricing_required"],
    [{ monthlyBudgetMicros: 100_000, requestCostMicros: 7 }, "admitted"],
    [{ providerLimit: 100_000, requestCostsMicros: { "llm.messages": 0 } }, "admitted"],
  ]) {
    const provider = await catalog(f, policy), row = native(provider);
    assert.equal(row.eligible, true);
    assert.deepEqual(provider.models[0].nativeCapabilities.endpoints.messages.hostedTools, webTools);
    assert.equal(provider.models[0].hostedToolAdmission, undefined);
    assert.deepEqual(row.hostedToolAdmission, { version: admissionVersion, web_search: verdict, web_fetch: verdict });
    assert.ok(provider.offers.filter(other => other !== row).every(other => other.hostedToolAdmission === undefined));
  }
  for (const policy of [{ monthlyBudgetMicros: 0, budgetMode: "soft" }, { monthlyBudgetMicros: 1, requestCostMicros: 7 }, { models: [] }]) {
    const provider = await catalog(f, policy);
    assert.ok(provider.offers.every(offer => offer.hostedToolAdmission === undefined));
  }
});

test("fetch needs measured token pricing but not the search tariff; neither tool inherits missing keys or a manifest route", async t => {
  const f = await setup(t), endpoint = f.provider.endpoints.find(endpoint => endpoint.id === "messages");
  const model = f.provider.models.find(model => model.id === id), { toolPricing } = endpoint;
  delete endpoint.toolPricing;
  const noSearchTariff = native(await catalog(f));
  assert.deepEqual(noSearchTariff.hostedToolAdmission, { version: admissionVersion, web_search: "pricing_required", web_fetch: "admitted" });
  endpoint.toolPricing = toolPricing;
  model.endpointPricing = { messages: { pricing: null, pricing_ref: null } };
  const noTokenPrice = native(await catalog(f, { budgetMode: "soft" }));
  for (const tool of webTools) assert.notEqual(noTokenPrice.hostedToolAdmission?.[tool], "admitted");
  delete model.endpointPricing;
  endpoint.native_proxy = false;
  assert.ok((await catalog(f)).offers.every(offer => offer.hostedToolAdmission === undefined));
  endpoint.native_proxy = true;
  delete f.env.ANTHROPIC_API_KEY;
  assert.ok((await catalog(f)).offers.every(offer => offer.hostedToolAdmission === undefined));
  await putGrantCredentials(f.env, "oauth/fixture/anthropic", { provider: "anthropic", kind: "subscription", enabled: true, accessToken: "synthetic-subscription", expiresAt: "2099-01-01T00:00:00.000Z", maintenance: { keepWarm: false } });
  const subscription = await catalog(f);
  assert.deepEqual(native(subscription).productOffers.map(offer => offer.productId), ["claude-subscription"]);
  assert.deepEqual(native(subscription).hostedToolAdmission, { version: admissionVersion, web_search: "admitted", web_fetch: "admitted" });
  const projected = await catalog(f, { models: [mythos] });
  assert.ok(projected.offers.every(offer => offer.hostedToolAdmission === undefined));
  f.provider.auth.grantTransports.subscription.endpointPaths.messages = "/elsewhere";
  assert.ok((await catalog(f)).offers.every(offer => offer.hostedToolAdmission === undefined));
});

test("API and subscription web-tool verdicts follow the selected product's exact model list", async t => {
  const f = await setup(t);
  async function verify(product, count) {
    const provider = await catalog(f, { models: null });
    const rows = provider.offers.filter(offer => offer.hostedToolAdmission);
    assert.equal(rows.length, count);
    assert.deepEqual(rows.map(row => row.modelId).sort(), f.provider.products.find(p => p.id === product).offers.find(offer => offer.endpoint === "messages").models.slice().sort());
    assert.equal(rows.some(row => row.modelId === mythos), product === "platform-api");
    for (const row of rows) {
      assert.deepEqual(row.productOffers.map(offer => offer.productId), [product]);
      assert.deepEqual(row.hostedToolAdmission, { version: admissionVersion, web_search: "admitted", web_fetch: "admitted" });
      assert.equal(row.eligible, true); assert.equal(row.transport, "http"); assert.equal(row.routeKind, "native"); assert.equal(row.route, nativePath);
    }
  }
  await verify("platform-api", 14);
  await putGrantCredentials(f.env, "oauth/fixture/anthropic", { provider: "anthropic", kind: "subscription", enabled: true, accessToken: "synthetic-subscription", expiresAt: "2099-01-01T00:00:00.000Z", maintenance: { keepWarm: false } });
  await verify("claude-subscription", 13);
});

test("Claude hosted tools require a known budget observation and sourced model facts", async t => {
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

test("a v1 declaration and its own exact source are both required for each Claude tool", async t => {
  const f = await setup(t), facts = f.provider.models.find(model => model.id === id).nativeCapabilities.endpoints.messages;
  for (const [declaration, sources, supported] of [
    [["web_search"], [searchSource], "web_search"],
    [["web_search"], [searchSource, fetchSource], "web_search"],
    [["web_fetch"], [searchSource, fetchSource], "web_fetch"],
    [webTools, [searchSource, fetchSource + "-copy"], "web_search"],
    [webTools, [fetchSource, searchSource + "-copy"], "web_fetch"],
  ]) {
    facts.hostedTools = declaration; facts.sources = sources;
    const provider = await catalog(f), row = native(provider);
    assert.deepEqual(provider.models[0].nativeCapabilities.endpoints.messages.hostedTools, [supported]);
    assert.deepEqual(row.hostedToolAdmission, { version: admissionVersion, [supported]: "admitted" });
    assert.ok(provider.offers.filter(other => other !== row).every(other => other.hostedToolAdmission === undefined));
  }
});

for (const [mode, policy] of [["soft", { budgetMode: "soft", monthlyBudgetMicros: 100_000 }], ["unmetered", {}]]) test(`${mode} fetch-only dispatch without a search tariff settles measured tokens`, async t => {
  const f = await setup(t), modelId = "anthropic/claude-opus-5-5";
  delete f.provider.endpoints.find(endpoint => endpoint.id === "messages").toolPricing;
  const facts = f.provider.models.find(model => model.id === modelId).nativeCapabilities.endpoints.messages;
  facts.hostedTools = ["web_fetch"]; facts.sources = [fetchSource];
  const tool = { type: "web_fetch_20250910", name: "web_fetch", max_uses: 2, max_content_tokens: 40 };
  f.upstream = async request => {
    assert.equal(request.url, "https://api.anthropic.com/v1/messages");
    assert.deepEqual((await request.json()).tools, [tool]);
    return Response.json({ type: "message", model: "claude-opus-5-5", content: [], stop_reason: "end_turn", usage: {
      input_tokens: 1000, output_tokens: 20, speed: "standard", inference_geo: "global", service_tier: "standard",
      server_tool_use: { web_fetch_requests: 2 },
    } });
  };
  const row = native(await catalog(f, { ...policy, models: [modelId] }), modelId);
  const response = await f.call(row.route, { model: "claude-opus-5-5", max_tokens: 32, messages: [{ role: "user", content: "fixture" }], tools: [tool] });
  assert.equal(response.status, 200, await response.text());
  await f.drain();
  const events = await f.events();
  assert.equal(f.sent.length, 1); assert.equal(events.length, 1);
  const [event] = events;
  assert.equal(event.actual_cost_micros, 4400); assert.equal(event.cost_basis, "manifest_pricing");
  assert.equal(event.hosted_tool_cost_micros, undefined); assert.equal(event.hosted_tool_pricing_ref, undefined);
  assert.deepEqual(row.hostedToolAdmission, { version: admissionVersion, web_fetch: "admitted" });
});
