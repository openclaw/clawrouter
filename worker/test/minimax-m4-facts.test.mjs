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
const plain = () => ({ model: model.id, messages: [{ role: "user", content: "Synthetic priced model fixture" }] });
const requestSources = ["https://platform.minimax.io/docs/api-reference/text-chat-openai.md", "https://platform.minimax.io/docs/api-reference/text-openai-api"];
const nativeSources = ["https://platform.minimax.io/docs/api-reference/api-overview.md", "https://platform.minimax.io/docs/api-reference/text-chat-openai.md", "https://platform.minimax.io/docs/api-reference/text-openai-api", "https://platform.minimax.io/docs/faq/models"];
const requestParameters = { chat_completions: { sources: requestSources, checkedAt: "2026-12-04", defaultReasoningEffort: "max", temperature: "unsupported", topP: "unsupported", toolCalling: "supported" } };
const pricing = { effectiveAt: "2026-12-04", checkedAt: "2026-12-04", source: "https://platform.minimax.io/docs/pricing/overview", inputMicrosPerMillion: 800000, outputMicrosPerMillion: 3100000, cachedInputMicrosPerMillion: 50000, cacheWriteInputMicrosPerMillion: null, cacheWrite5mInputMicrosPerMillion: null, cacheWrite1hInputMicrosPerMillion: null, maxInputTokens: 1000000, maxRequestInputTokens: null, defaultMaxOutputTokens: 262144, inputTokenOverhead: 1024, longContext: null };

test("MiniMax M4 compiles exactly the facts qualified from pages that name the model", () => {
  assert.equal(model.id, "minimax/MiniMax-M4"); assert.equal(model.upstream, "MiniMax-M4"); assert.equal(model.displayName, "MiniMax M4");
  assert.deepEqual(model.capabilities, ["llm.chat"]);
  assert.deepEqual(model.supportedReasoningEfforts, ["low", "medium", "high", "xhigh", "max"]);
  assert.deepEqual(model.requestParameters, requestParameters);
  const facts = model.nativeCapabilities.endpoints.chat_completions;
  assert.deepEqual(facts.sources, nativeSources);
  assert.deepEqual(facts.input, ["text", "image", "video"]);
  assert.deepEqual(facts.inference, { chat: true });
  assert.equal(facts.contextWindow, 1_000_000);
  assert.equal(facts.maxOutputTokens, 262_144);
  assert.equal(facts.contextTokens, facts.contextWindow - facts.maxOutputTokens);
  assert.equal(model.pricing_ref, "minimax-m4-standard-2026-12-04");
  assert.deepEqual(model.pricing, pricing);
  // No disposition, tier, cache-write or endpoint price is published for M4.
  assert.equal(model.availability, undefined); assert.equal(model.endpointPricing, undefined); assert.equal(model.codexModel, undefined);
  assert.equal(model.pricing.serviceTiers, undefined);
  const indexed = compiled.model_index[model.id];
  assert.equal(indexed.provider, "minimax"); assert.equal(indexed.upstream, "MiniMax-M4");
  assert.deepEqual(indexed.supportedReasoningEfforts, model.supportedReasoningEfforts);
  assert.deepEqual(indexed.requestParameters, requestParameters); assert.deepEqual(indexed.nativeCapabilities, model.nativeCapabilities);
  assert.equal(indexed.pricing_ref, "minimax-m4-standard-2026-12-04"); assert.deepEqual(indexed.pricing, pricing);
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

test("MiniMax M4 reserves and admits hard budgets from the qualified price card", () => {
  const body = plain();
  // 102 body bytes plus the 1,024-token overhead; an omitted output limit
  // reserves the published 262,144-token max_completion_tokens ceiling.
  assert.deepEqual(estimateCost(model, body, null, "llm.chat", endpoint),
    { reserveMicros: 813548, basis: "manifest_pricing", inputTokens: 1126, outputTokens: 262144 });
  assert.deepEqual(estimateCost(model, { ...body, max_completion_tokens: 16 }, null, "llm.chat", endpoint),
    { reserveMicros: 973, basis: "manifest_pricing", inputTokens: 1153, outputTokens: 16 });
  assert.deepEqual(estimateCost(model, { ...body, service_tier: "standard" }, null, "llm.chat", endpoint),
    { reserveMicros: 813569, basis: "manifest_pricing", inputTokens: 1152, outputTokens: 262144 });
  const cost = estimateCost(model, body, null, "llm.chat", endpoint);
  for (const [caller, providerLimit] of [[10000000, null], [null, 10000000], [10000000, 10000000]]) {
    assert.equal(validateBudgetReservation("llm.chat", cost, caller, { monthlyBudgetMicros: providerLimit }), true);
  }
  for (const fixed of [0, 17]) assert.deepEqual(estimateCost(model, body, fixed, "llm.chat", endpoint),
    { reserveMicros: fixed, basis: "policy_fixed", inputTokens: null, outputTokens: null });
});

test("MiniMax M4 does not change the existing rows, order, route or unknown model passthrough", () => {
  assert.deepEqual(provider.models.filter(row => row.capabilities.includes("llm.chat")).map(row => row.upstream),
    ["MiniMax-M2.7", "MiniMax-M3", "MiniMax-M2.7-highspeed", "MiniMax-M3.1-Flash", "MiniMax-M4"]);
  assert.equal(provider.models[0].upstream, "MiniMax-M2.7");
  assert.equal(provider.models[0].pricing_ref, "minimax-m2-7-standard-2026-06-22");
  assert.equal(provider.models[0].pricing.inputMicrosPerMillion, 300000);
  assert.equal(provider.models[0].pricing.outputMicrosPerMillion, 1200000);
  const flash = provider.models.find(row => row.upstream === "MiniMax-M3.1-Flash");
  assert.equal(flash.pricing_ref, "minimax-m3-1-flash-standard-2026-11-03");
  assert.equal(flash.pricing.inputMicrosPerMillion, 150000);
  assert.equal(flash.pricing.cachedInputMicrosPerMillion, 15000);
  assert.equal(flash.pricing.outputMicrosPerMillion, 600000);
  assert.deepEqual(provider.endpoints.map(value => value.id), ["chat_completions", "h3_video_cancel", "h3_video_create", "h3_video_get", "images_edits", "images_generations"]);
  assert.deepEqual(endpoint.modelPassthrough, { pricing_ref: null, pricing: null });
  const unknown = providerModel(provider, "synthetic-unknown-model", endpoint);
  assert.equal(unknown.pricing, null); assert.equal(unknown.nativeCapabilities, undefined);
  assert.deepEqual(estimateCost(unknown, plain(), null, "llm.chat", endpoint),
    { reserveMicros: 1, basis: "flat_fallback", inputTokens: null, outputTokens: null });
});
