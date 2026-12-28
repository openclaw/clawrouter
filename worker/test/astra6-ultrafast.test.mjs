import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
const { fixture } = await import("./http-continuation-fixture.mjs");
const { normalizeCredential } = await import("../credentials.ts");
const { nextCredential } = await import("../credential-mutation.ts");
const { allowedServiceTiers } = await import("../../shared/service-tiers.ts");
const model = "openai/gpt-6-astra";
const body = { model, service_tier: "ultrafast", max_output_tokens: 16 };

const { setHotCacheClock } = await import("../hot-cache.ts");
for (const seconds of [0, 60]) test(`admin PUT grants Astra 6 Ultrafast only to the selected existing key (cache ${seconds}s)`, async t => {
  const f = await fixture(t, false, { limit: 5_000_000, fixedCost: null });
  let clock = Date.now();
  setHotCacheClock(() => clock);
  f.env.CLAWROUTER_HOT_CACHE_MAX_AGE_SECONDS = String(seconds);
  await f.mutateCredential({ operation: "create", credentialId: "peer", credential: f.credential });
  const set = astra6Ultrafast => f.mutateCredential({ operation: "put", credentialId: "fixture", credential: normalizeCredential({ policyId: "fixture", enabled: true, astra6Ultrafast }, true) });
  assert.equal((await f.request(body)).status, 400);
  await set(true);
  clock += seconds * 1000 + 1;
  assert.equal((await f.request(body, { authorization: "Bearer clawrouter-live-peer-fixture-secret" })).status, 400);
  assert.equal((await f.request({ ...body, model: "openai/gpt-6.3-astra" })).status, 400);
  assert.equal(f.sent.length, 0);
  for (const tier of ["ultrafast", "default"]) {
    f.response = () => Response.json({ id: `resp_${tier}`, object: "response", status: "completed", output: [], service_tier: tier, usage: { input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 } } });
    const response = await f.request(tier === "default" ? { model, max_output_tokens: 16 } : body);
    assert.equal(response.status, 200, await response.clone().text());
    await f.consume(response);
    assert.equal(f.sent.at(-1).body.service_tier, tier);
    assert.equal(f.events.at(-1).actual_cost_micros, tier === "default" ? 200 : 1200);
  }
  await set(false);
  clock += seconds * 1000 + 1;
  assert.equal((await f.request(body)).status, 400);
  assert.equal(f.sent.length, 2);
});

test("personal mutations, Team and narrowed keys cannot acquire the grant", () => {
  const policy = { generation: "g1" };
  const existing = { enabled: true, secretSha256: "a".repeat(64), policyId: "fixture", policyGeneration: "g1" };
  const update = (credential, scope = "admin") => nextCredential({ operation: "put", scope, credential }, existing, policy, null, {});
  const grant = { ...existing, astra6Ultrafast: true };
  assert.throws(() => update(grant, "personal"));
  assert.throws(() => update({ ...grant, secretSha256: "b".repeat(64) }));
  assert.throws(() => normalizeCredential({ ...grant, astra6Ultrafast: "true" }));
  assert.equal(nextCredential({ operation: "rotate", scope: "admin", secretSha256: "b".repeat(64) }, grant, policy, null, {}).astra6Ultrafast, undefined);
  for (const [id, tiers] of [["team_server", null], ["fixture", ["default"]], ["fixture", ["priority"]]]) assert.ok(!allowedServiceTiers(id, {}, model, tiers, true).includes("ultrafast"));
});

test("Astra 6 Ultrafast charges cached input, writes and output on both sides of 272K", async () => {
  const { actualModelCost, estimateModelCost } = await import("../pricing.ts");
  const { providerById } = await import("../provider-catalog.ts");
  const pricing = providerById("openai").models.find(m => m.id === model).pricing;
  const continuation = { previous_response_id: "opaque" };
  assert.equal(estimateModelCost(pricing, { ...continuation, service_tier: "ultrafast" }).reserveMicros, 195_900_000);
  assert.equal(estimateModelCost(pricing, continuation).reserveMicros, 65_300_000);
  const usage = { serviceTier: "ultrafast", input: 272000, output: 1000, cached: 100000, cacheWrite: 100000, cacheWrite5m: null, cacheWrite1h: null };
  assert.equal(actualModelCost(pricing, usage), 12720000);
  assert.equal(actualModelCost(pricing, { ...usage, input: 272001 }), 25290120);
});

test("legacy policy tiers cannot activate Astra without Fast and an explicit grant", () => {
  for (const [allowed, flag] of [[["default", "priority", "ultrafast"], false], [["default", "ultrafast"], true]]) {
    assert.ok(!allowedServiceTiers("fixture", { serviceTiers: { allowed } }, model, null, flag).includes("ultrafast"));
  }
});

test("an OpenRouter passthrough name cannot consume an OpenAI grant", async () => {
  const { assertServiceTier } = await import("../service-tiers.ts");
  const selection = { provider: { id: "openrouter" }, model: { id: model }, endpoint: { request_format: "openai.chat_completions" }, body };
  assert.throws(() => assertServiceTier({ policyId: "fixture", policy: {}, astra6Ultrafast: true }, selection), { code: "service_tier_not_allowed" });
});

test("an opt-in cannot reactivate a revoked key", () => {
  const existing = { enabled: false, secretSha256: "a".repeat(64), policyId: "fixture", policyGeneration: "g1" };
  const credential = normalizeCredential({ policyId: "fixture", astra6Ultrafast: true }, true);
  assert.throws(() => nextCredential({ operation: "put", scope: "admin", credential }, existing, { generation: "g1" }, null, {}), { code: "invalid_credential" });
});

test("the v1 catalog keeps internal tier flags private and automatic quotes stable", async t => {
  const { default: handler } = await import("../index.ts");
  const { createGatewayCatalogPricing } = await import("../../scripts/fusion-gateway-pricing.mjs");
  const f = await fixture(t, false, { limit: 500_000_000, fixedCost: null });
  f.env.CLAWROUTER_HOT_CACHE_MAX_AGE_SECONDS = "0";
  const quotes = [];
  for (const granted of [false, true]) {
    if (granted) await f.mutateCredential({ operation: "put", credentialId: "fixture", credential: { ...f.credential, astra6Ultrafast: true } });
    const response = await handler.fetch(new Request("https://router.example/v1/catalog", { headers: { authorization: "Bearer clawrouter-live-fixture-fixture-secret" } }), f.env);
    assert.equal(response.status, 200);
    const catalog = await response.json();
    const astra = catalog.providers.find(p => p.id === "openai").models.find(m => m.id === model);
    assert.ok(!JSON.stringify(astra.pricing).includes("explicitOnly"));
    assert.ok(!astra.pricing.serviceTiers.some(c => c.id === "ultrafast"));
    assert.equal(astra.explicitServiceTierPricing?.some(c => c.id === "ultrafast" && c.explicitOnly) ?? false, granted);
    const estimator = createGatewayCatalogPricing({ catalog, models: [model] });
    quotes.push(estimator.quote({ model, requestBytes: 200, maxCompletionTokens: 30 }));
  }
  assert.equal(quotes[0], quotes[1]);
});

test("explicit-only cards cannot enter v1 through endpoint pricing", async () => {
  const { readFileSync } = await import("node:fs");
  const { parse } = await import("yaml");
  const { compileProviderSnapshot } = await import("../../scripts/provider-compiler.mjs");
  const manifest = parse(readFileSync("providers/openai.provider.yaml", "utf8"));
  const astra = manifest.models.entries.find(m => m.id === model);
  const pricing = structuredClone(astra.pricing);
  astra.endpointPricing = { chat_completions: { pricingRef: "fixture-astra-chat", pricing } };
  assert.throws(() => compileProviderSnapshot([manifest]), /explicitOnly requires model-level pricing/);
  pricing.serviceTiers = pricing.serviceTiers.filter(card => !card.explicitOnly);
  assert.doesNotThrow(() => compileProviderSnapshot([manifest]));
});
