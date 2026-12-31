import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../../scripts/provider-compiler.mjs";
const { estimateModelCost, actualModelCost } = await import("../pricing.ts");
const { estimateCost } = await import("../proxy-accounting.ts");
const { assertServiceTier } = await import("../service-tiers.ts");
const { providerModel } = await import("../provider-catalog.ts");
const { prepareManifestRequest } = await import("../proxy-selection.ts");

const manifest = parse(readFileSync(new URL("../../providers/mistral.provider.yaml", import.meta.url), "utf8"));
const snapshot = compileProviderSnapshot([manifest]), provider = snapshot.providers[0];
const endpoint = provider.endpoints.find(endpoint => endpoint.id === "chat_completions");
const ids = ["codestral-latest", "mistral-large-latest", "mistral-small-latest"];

test("the frozen Mistral identities remain exact Chat models without replacing defaults or granting embeddings", () => {
  assert.equal(provider.models[0].id, "mistral/mistral-medium-3-5");
  for (const upstream of ids) {
    const id = `mistral/${upstream}`, model = snapshot.model_index[id];
    assert.equal(model.upstream, upstream);
    assert.deepEqual(model.capabilities, ["llm.chat"]);
    const facts = model.nativeCapabilities.endpoints.chat_completions;
    assert.equal(facts.checkedAt, upstream === "mistral-large-latest" ? "2026-12-30" : "2026-11-03");
    assert.equal(facts.maxOutputTokens, undefined, "a frozen client default is not a provider maximum");
    assert.deepEqual(facts.input, upstream === "codestral-latest" ? ["text"] : ["text", "image"]);
    const body = { model: id, messages: [{ role: "user", content: "fixture input" }], stream: true, max_tokens: 16 };
    assert.deepEqual(prepareManifestRequest(provider, endpoint, body, {}, {}).body, { ...body, model: upstream });
    assert.throws(() => prepareManifestRequest(provider, provider.endpoints.find(e => e.id === "embeddings"), { model: id, input: "fixture" }, {}, {}), /does not support/);
  }
  const large = snapshot.model_index["mistral/mistral-large-latest"];
  assert.equal(large.nativeCapabilities.endpoints.chat_completions.contextWindow, 1000000);
  assert.equal(endpoint.outputTokenLimit.field, "max_tokens");
  assert.deepEqual(large.supportedReasoningEfforts, ["low", "medium", "high"]);
  assert.equal(snapshot.model_index["mistral/codestral-latest"].availability.status, "deprecated");
  assert.deepEqual(snapshot.model_index["mistral/mistral-small-latest"].supportedReasoningEfforts, ["none", "high"]);
  assert.equal(snapshot.model_index["mistral/codestral-latest"].supportedReasoningEfforts, undefined);
});

test("current Mistral prices reserve a full output ceiling and bill cached tokens explicitly", () => {
  for (const [name, bound, input, cached, output] of [
    ["codestral-latest", 131072, 300000, 30000, 900000],
    ["mistral-large-latest", 1000000, 700000, 70000, 2100000],
    ["mistral-small-latest", 262144, 150000, 15000, 600000],
  ]) {
    const pricing = snapshot.model_index[`mistral/${name}`].pricing;
    assert.deepEqual([pricing.inputMicrosPerMillion, pricing.cachedInputMicrosPerMillion, pricing.outputMicrosPerMillion], [input, cached, output]);
    assert.equal(pricing.maxInputTokens, bound);
    assert.equal(pricing.defaultMaxOutputTokens, bound);
    assert.equal(actualModelCost(pricing, { input: 1000, output: 100, cached: 500 }, "openai.chat_completions"), null, "missing served-tier evidence retains conservative settlement");
    assert.equal(estimateModelCost(pricing, { messages: [] }, endpoint).outputTokens, bound);
    const standard = estimateModelCost(pricing, { messages: [], max_tokens: 100, service_tier: "standard_only" }, endpoint);
    const automatic = estimateModelCost(pricing, { messages: [], max_tokens: 100, service_tier: "auto" }, endpoint);
    assert.equal(standard.pricingAvailable, undefined);
    assert.ok(automatic.reserveMicros > standard.reserveMicros);
    assert.equal(actualModelCost(pricing, { input: 1000, output: 100, cached: 500, serviceTier: "priority" }, "openai.chat_completions"), Math.ceil((500 * input + 500 * cached + 100 * output) * 1.75 / 1000000));
    assert.equal(actualModelCost(pricing, { input: 1000, output: 100, cached: 500, serviceTier: "standard" }, "openai.chat_completions"), Math.ceil((500 * input + 500 * cached + 100 * output) / 1000000));
  }
  const small = snapshot.model_index["mistral/mistral-small-latest"].pricing;
  const image = estimateModelCost(small, { messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://example.com/image.png" } }] }], max_tokens: 16 }, endpoint);
  assert.equal(image.inputTokens, 262144);
  assert.equal(image.outputTokens, 16);
  assert.equal(estimateModelCost(small, { messages: [], service_tier: "future" }, endpoint).pricingAvailable, false);
});

test("Large 4 gates document pricing and only permits automatic Priority with both grants", () => {
  const model = providerModel(provider, "mistral-large-latest", endpoint, true);
  const body = { messages: [{ role: "user", content: [{ type: "document_url", document_url: "https://example.org/a.pdf" }] }] };
  assert.equal(estimateCost(model, body, null, "llm.chat", endpoint).pricingGap, "opaque_input_bound");
  assert.equal(estimateCost(model, body, 7, "llm.chat", endpoint).basis, "policy_fixed");
  const file = { messages: [{ role: "user", content: [{ type: "file", file_id: "sample" }] }] };
  assert.equal(estimateCost(model, file, null, "llm.chat", endpoint).pricingGap, "opaque_input_bound");
  assert.equal(estimateCost(model, { ...file, tools: [{ type: "image_generation" }] }, null, "llm.chat", endpoint).pricingGap, "hosted_tool_fee");
  for (const max_tokens of [undefined, 0, 128]) {
    const request = { messages: [], max_tokens, max_output_tokens: 1, max_completion_tokens: 2 };
    assert.equal(estimateCost(model, request, null, "llm.chat", endpoint).outputTokens, max_tokens || 1_000_000);
  }
  const both = ["default", "priority"], saved = ["standard_only"];
  for (const [allowed, serviceTiers, raw] of [[both, saved, "auto"], [saved, both, undefined], [saved, saved, "standard_only"], [both, both, "auto"]]) {
    const selection = { provider, endpoint, model, body: raw ? { service_tier: raw } : {} };
    assertServiceTier({ policyId: "member", policy: { serviceTiers: { allowed } }, serviceTiers }, selection, null);
    assert.equal(selection.body.service_tier, allowed === both && serviceTiers === both ? "auto" : "standard_only");
  }
});

test("upstream aliases and dynamic identities cannot acquire a current replacement tariff", () => {
  for (const name of ["devstral-medium-latest", "mistral-medium-2508"]) {
    const model = snapshot.model_index[`mistral/${name}`];
    assert.equal(model.availability.status, "upstream_alias");
    assert.equal(model.availability.servingModel, "mistral-medium-3-5");
    assert.equal(model.upstream, name);
    assert.equal(model.pricing, null);
    assert.equal(model.pricing_ref, null);
  }
  const unknown = providerModel(provider, "mistral-future", endpoint, true);
  assert.equal(unknown.pricing, null);
  assert.equal(unknown.nativeCapabilities, undefined);
});
