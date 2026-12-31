import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../../scripts/provider-compiler.mjs";
const { prepareManifestRequest } = await import("../proxy-selection.ts");
const { providerModel } = await import("../provider-catalog.ts");
const { estimateCost } = await import("../proxy-accounting.ts");
const { validateBudgetReservation } = await import("../accounting.ts");
const { estimateModelCost, actualModelCost } = await import("../pricing.ts");

const manifest = parse(readFileSync(new URL("../../providers/fireworks.provider.yaml", import.meta.url), "utf8"));
const snapshot = compileProviderSnapshot([manifest]), provider = snapshot.providers[0];
const endpoint = provider.endpoints.find(endpoint => endpoint.id === "chat_completions");
const model = provider.models.find(model => model.id === "fireworks/glm-5.3-fast");

test("Fireworks Fast preserves the frozen router ID, native payload and existing defaults", () => {
  assert.equal(provider.models[0].id, "fireworks/glm-5.2");
  const body = { model: model.id, messages: [{ role: "user", content: "fixture" }], stream: true,
    tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }] };
  const before = structuredClone(body), prepared = prepareManifestRequest(provider, endpoint, body, {}, {});
  assert.deepEqual(prepared.body, { ...body, model: "accounts/fireworks/routers/glm-5p3-fast" });
  assert.deepEqual(body, before);
  assert.deepEqual(model.capabilities, ["llm.chat"]);
  assert.equal(model.nativeCapabilities.endpoints.chat_completions.contextWindow, 1048576);
  assert.equal(model.nativeCapabilities.endpoints.chat_completions.maxOutputTokens, undefined);
  assert.deepEqual(model.nativeCapabilities.endpoints.chat_completions.input, ["text"]);
  assert.equal(model.requestParameters.chat_completions.toolCalling, "supported");
  assert.equal(providerModel(provider, "accounts/fireworks/routers/future-fast", endpoint, true).pricing, null);
  const standard = prepareManifestRequest(provider, endpoint, { ...body, model: "fireworks/glm-5.3" }, {}, {});
  assert.deepEqual(standard.body, { ...body, model: "accounts/fireworks/models/glm-5p3" });
});

test("Fireworks Standard prices observed tiers separately from Fast and dedicated deployments", () => {
  const standard = snapshot.model_index["fireworks/glm-5.3"];
  assert.ok(standard.pricing.serviceTiers.some(tier => tier.id === "flex"));
  const selected = { ...endpoint, selectedUpstreamModel: standard.upstream };
  assert.equal(estimateModelCost(standard.pricing, { max_output_tokens: 128 }, selected).outputTokens, 1_048_576);
  for (const field of ["max_completion_tokens", "max_tokens"]) assert.equal(estimateModelCost(standard.pricing, { [field]: 128 }, selected).outputTokens, 128);
  const usage = { input: 1000, cached: 500, output: 100 };
  for (const [serviceTier, cost] of [["default", 1270], ["priority", 1588], ["spot", 635], ["flex", 1270], ["auto", null], ["fast", null]]) {
    assert.equal(actualModelCost(standard.pricing, { ...usage, serviceTier }, endpoint.request_format), cost, serviceTier);
  }
  assert.equal(actualModelCost(standard.pricing, usage, endpoint.request_format), null);
  assert.equal(estimateModelCost(standard.pricing, { service_tier: "fast" }, endpoint).pricingAvailable, false);
  const dedicated = standard.upstream + "#accounts/example/deployments/demo";
  assert.equal(providerModel(provider, dedicated, endpoint, true).pricing, null);
});

test("Fireworks Fast uses its own cached tariff and conservative full-context output ceiling", () => {
  const pricing = model.pricing;
  assert.deepEqual([pricing.inputMicrosPerMillion, pricing.cachedInputMicrosPerMillion, pricing.outputMicrosPerMillion], [2100000, 390000, 6600000]);
  assert.equal(pricing.checkedAt, "2026-11-03");
  assert.equal(estimateModelCost(pricing, { messages: [] }, endpoint).outputTokens, 1048576);
  assert.equal(estimateModelCost(pricing, { messages: [], max_tokens: 16 }, endpoint).outputTokens, 16);
  assert.equal(actualModelCost(pricing, { input: 1000, cached: 500, output: 100, serviceTier: "default" }, endpoint.request_format), 1905);
  assert.equal(actualModelCost(pricing, { input: 1000, cached: 500, output: 100 }, endpoint.request_format), null);
  assert.equal(actualModelCost(pricing, { input: 1000, cached: null, output: 100, serviceTier: "default" }, endpoint.request_format), 2760);
  assert.equal(snapshot.model_index[model.id].pricing_ref, "fireworks-glm-5p3-fast-2026-11-03");
});

test("Fireworks Fast preserves automatic reservation and denies unqualified tiers before dispatch", () => {
  const plain = { messages: [], max_tokens: 16 }, connection = { providerId: provider.id, monthlyBudgetMicros: 10000000 };
  const expected = estimateCost(model, plain, null, "llm.chat", endpoint);
  for (const service_tier of [undefined, "default", "auto", "flex"]) {
    const cost = estimateCost(model, { ...plain, ...(service_tier === undefined ? {} : { service_tier }) }, null, "llm.chat", endpoint);
    assert.equal(cost.basis, "manifest_pricing");
    assert.equal(validateBudgetReservation("llm.chat", cost, null, connection), true);
    assert.equal(estimateModelCost(model.pricing, { ...plain, service_tier }, endpoint).pricingAvailable, undefined);
  }
  assert.ok(expected.reserveMicros > 0);
  assert.ok(model.pricing.serviceTiers.every(tier => !tier.aliases.includes("auto")));
  assert.equal(actualModelCost(model.pricing, { input: 1000, cached: 500, output: 100, serviceTier: "auto" }, endpoint.request_format), null);
  for (const service_tier of ["priority", "fast", "future"]) {
    const cost = estimateCost(model, { ...plain, service_tier }, null, "llm.chat", endpoint);
    assert.equal(cost.basis, "unpriced_service_tier");
    assert.throws(() => validateBudgetReservation("llm.chat", cost, null, connection), error => error.code === "pricing_required");
  }
});
