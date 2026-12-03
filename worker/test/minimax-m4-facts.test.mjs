import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../../scripts/provider-compiler.mjs";
const { configuredUpstream } = await import("../providers.ts"); const { providerModel } = await import("../provider-catalog.ts");
const { prepareManifestRequest } = await import("../proxy-selection.ts");
const { estimateCost } = await import("../proxy-accounting.ts");
const { validateBudgetReservation } = await import("../accounting.ts");
const manifest = parse(readFileSync(new URL("../../providers/minimax.provider.yaml", import.meta.url), "utf8"));
const compiled = compileProviderSnapshot([manifest]), provider = compiled.providers[0];
const endpoint = provider.endpoints.find(value => value.id === "chat_completions");
const model = provider.models.find(value => value.upstream === "MiniMax-M4");
const plain = () => ({ model: model.id, messages: [{ role: "user", content: "Synthetic unpriced model fixture" }] });

test("MiniMax M4 compiles as an unpriced passthrough card without manufacturing qualified facts", () => {
  assert.equal(model.id, "minimax/MiniMax-M4"); assert.equal(model.upstream, "MiniMax-M4");
  assert.deepEqual(model.capabilities, ["llm.chat"]);
  assert.equal(model.pricing, null); assert.equal(model.pricing_ref, null);
  assert.equal(model.nativeCapabilities, undefined);
  assert.equal(model.requestParameters, undefined);
  assert.equal(model.supportedReasoningEfforts, undefined);
  assert.equal(model.availability, undefined); assert.equal(model.endpointPricing, undefined);
  assert.deepEqual(compiled.model_index[model.id].nativeCapabilities, undefined);
  assert.equal(compiled.model_index[model.id].pricing, null);
});

test("MiniMax M4 uses the existing selected-key Chat transport and preserves the caller body", () => {
  for (const extra of [{}, { service_tier: "standard" }, { max_completion_tokens: 16 }]) {
    const body = { ...plain(), ...extra };
    const prepared = prepareManifestRequest(provider, endpoint, body, {}, {});
    assert.equal(prepared.model.upstream, "MiniMax-M4"); assert.equal(prepared.body.model, "MiniMax-M4");
    assert.deepEqual(prepared.body.messages, body.messages);
    for (const key of Object.keys(extra)) assert.deepEqual(prepared.body[key], extra[key]);
  }
  const upstream = configuredUpstream(provider, null, { MINIMAX_API_KEY: "synthetic-selected-key" });
  assert.equal(upstream.baseUrl, "https://api.minimax.io"); assert.equal(endpoint.path, "/v1/chat/completions");
  assert.equal(endpoint.request_format, "openai.chat_completions"); assert.equal(endpoint.response_format, "openai.chat_completions");
  assert.equal(upstream.headers.get("Authorization"), "Bearer synthetic-selected-key");
});

test("MiniMax M4 unknown facts cannot certify hard-dollar costs", () => {
  for (const body of [plain(), { ...plain(), max_completion_tokens: 16 }]) {
    const cost = estimateCost(model, body, null, "llm.chat", endpoint);
    assert.equal(cost.basis, "flat_fallback"); assert.equal(cost.inputTokens, null); assert.equal(cost.outputTokens, null);
    for (const [caller, providerLimit] of [[10000, null], [null, 10000], [10000, 10000]]) {
      assert.throws(() => validateBudgetReservation("llm.chat", cost, caller, { monthlyBudgetMicros: providerLimit }), error => error.code === "pricing_required");
    }
    for (const fixed of [0, 17]) assert.deepEqual(estimateCost(model, body, fixed, "llm.chat", endpoint),
      { reserveMicros: fixed, basis: "policy_fixed", inputTokens: null, outputTokens: null });
  }
});

test("MiniMax M4 does not change the existing rows, order, route or unknown model passthrough", () => {
  assert.deepEqual(provider.models.filter(row => row.capabilities.includes("llm.chat")).map(row => row.upstream),
    ["MiniMax-M2.7", "MiniMax-M3", "MiniMax-M2.7-highspeed", "MiniMax-M3.1-Flash", "MiniMax-M4"]);
  assert.equal(provider.models[0].upstream, "MiniMax-M2.7");
  assert.equal(provider.models[0].pricing_ref, "minimax-m2-7-standard-2026-06-22");
  assert.equal(provider.models[0].pricing.inputMicrosPerMillion, 300000);
  assert.equal(provider.models[0].pricing.outputMicrosPerMillion, 1200000);
  assert.deepEqual(provider.endpoints.map(value => value.id), ["chat_completions", "h3_video_cancel", "h3_video_create", "h3_video_get", "images_edits", "images_generations"]);
  assert.deepEqual(endpoint.modelPassthrough, { pricing_ref: null, pricing: null });
  const unknown = providerModel(provider, "synthetic-unknown-model", endpoint);
  assert.equal(unknown.pricing, null); assert.equal(unknown.nativeCapabilities, undefined);
});
