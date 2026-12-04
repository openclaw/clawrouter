import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
const { accountingReceipt, estimateCost } = await import("../proxy-accounting.ts");
const { extractUsageTokens } = await import("../token-usage.ts");
const { anthropicModifiers } = await import("../anthropic-pricing.ts");
const { providerById } = await import("../provider-catalog.ts");
const { reportingCost } = await import("../usage-report-cost.ts");
const { projectUsageEvent } = await import("../usage-report-store.ts");

// Bundled manifest cards, not synthetic rates: the report must reflect the routed card.
const card = (provider, upstream) => {
  const model = providerById(provider).models.find(value => value.upstream === upstream);
  assert.ok(model?.pricing, provider + "/" + upstream);
  return model;
};
const reservation = { reservations: [], reservedMicros: 1000 };
function receipt(model, body, format, capability, tokens, { fixed = 1000, billable = true, extra = {} } = {}) {
  const cost = estimateCost(model, body, fixed, capability, { request_format: format });
  assert.equal(cost.basis, "policy_fixed");
  const facts = { event: { capability, cost_basis: cost.basis }, model: { pricing: model.pricing, upstream: model.upstream }, fixed, cost, requestFormat: format, startedAtMs: 0,
    ...(format === "anthropic.messages" ? { anthropicRequest: anthropicModifiers(body) } : {}), ...extra };
  return accountingReceipt(facts, { occurredAtMs: 1, statusCode: billable ? 200 : 503, status: billable ? "success" : "provider_error", billable, tokens, reservation, contentRef: null });
}
function assertFixed(event, fixed, upstream, reason) {
  // The policy tariff stays the debit; the manifest token cost is reporting evidence only.
  assert.equal(event.actual_cost_micros, fixed); assert.equal(event.cost_basis, "policy_fixed"); assert.equal(event.reserved_cost_micros, 1000);
  assert.equal(event.reporting_known_cost_micros, null);
  assert.equal(event.reporting_estimated_cost_micros, upstream); assert.equal(event.reporting_estimate_reason, reason);
  assert.deepEqual(reportingCost(event), { lane: "unattributed", costClass: "estimated", amount: upstream });
  const detail = projectUsageEvent({ ...event, id: "e", occurred_at_ms: 1, provider: "p", status: "success" });
  assert.equal(detail.recordedChargeMicros, fixed); assert.equal(detail.reportingCostMicros, upstream); assert.equal(detail.estimateReason, reason);
}

test("Gemini 4 Neon GenerateContent on a fixed tariff records upstream cost at the manifest card", () => {
  const model = card("google-gemini", "gemini-4-neon");
  // 200k uncached x $3 + 800k cached x $0.15 + 100k output (incl. thoughts) x $15.
  const tokens = { ...extractUsageTokens({ usageMetadata: { promptTokenCount: 1_000_000, cachedContentTokenCount: 800_000, candidatesTokenCount: 90_000, thoughtsTokenCount: 10_000, totalTokenCount: 1_100_000 } }), serviceTier: "standard" };
  for (const fixed of [1, 0]) assertFixed(receipt(model, { contents: [{ role: "user", parts: [{ text: "x" }] }] }, "google.generate_content", "llm.generate", tokens, { fixed }), fixed, 2_220_000, "upstream_manifest_rate");
  // An unresolved served tier cannot select a Gemini card: the row stays a plain fixed tariff.
  const unresolved = receipt(model, {}, "google.generate_content", "llm.generate", { ...tokens, serviceTier: null });
  assert.equal(unresolved.reporting_estimated_cost_micros, undefined);
  assert.deepEqual(reportingCost(unresolved), { lane: "unattributed", costClass: "fixed", amount: 1000 });
  // Image/audio generation output tokens are not text-priced.
  for (const flag of ["googleImage", "googleAudio"]) assert.equal(receipt(model, {}, "google.generate_content", "llm.generate", tokens, { extra: { [flag]: true } }).reporting_estimated_cost_micros, undefined);
});

test("OpenAI Responses and Chat fixed tariffs record exact or disclosed upper upstream cost", () => {
  const model = card("openai", "gpt-6.2-sol");
  const response = { object: "response", service_tier: "default", usage: { input_tokens: 200_000, input_tokens_details: { cached_tokens: 120_000, cache_write_tokens: 0 }, output_tokens: 10_000, output_tokens_details: { reasoning_tokens: 0 } } };
  const tokens = extractUsageTokens(response);
  // 80k uncached x $2 + 120k cached x $0.10 + 10k output x $10. This card settles
  // token-priced calls as a published upper bound, and the reason says so.
  assert.equal(model.pricing.settlementBasis, "published_upper_bound");
  assertFixed(receipt(model, { input: "x" }, "openai.responses", "llm.responses", tokens), 1000, 272_000, "upstream_published_upper_bound_rate");
  assertFixed(receipt(model, { messages: [{ role: "user", content: "x" }] }, "openai.chat_completions", "llm.chat", tokens, { fixed: 1 }), 1, 272_000, "upstream_published_upper_bound_rate");
  // Unreported cache writes keep the existing disclosed maximum-rate allocation (80k at $5).
  assertFixed(receipt(model, { input: "x" }, "openai.responses", "llm.responses", { ...tokens, cacheWrite: null }), 1000, 512_000, "upstream;cache_write_unreported_max_rate_allocation");
});

test("Anthropic Messages fixed tariffs qualify modifiers before recording upstream cost", () => {
  const model = card("anthropic", "claude-opus-5-5");
  const usage = { input_tokens: 100_000, cache_read_input_tokens: 400_000, cache_creation_input_tokens: 100_000, cache_creation: { ephemeral_5m_input_tokens: 100_000, ephemeral_1h_input_tokens: 0 }, output_tokens: 20_000, service_tier: "standard", inference_geo: "global", speed: "standard" };
  const body = { model: "claude-opus-5-5", max_tokens: 64, messages: [{ role: "user", content: "x" }] };
  // 100k uncached x $4 + 400k cached x $0.20 + 100k 5m writes x $5 + 20k output x $20.
  assertFixed(receipt(model, body, "anthropic.messages", "llm.messages", extractUsageTokens({ type: "message", usage })), 1000, 1_380_000, "upstream_manifest_rate");
  // Unpriced served modifiers have no qualified card: no estimate, the fixed debit is unchanged.
  const priority = receipt(model, body, "anthropic.messages", "llm.messages", extractUsageTokens({ type: "message", usage: { ...usage, service_tier: "priority" } }));
  assert.equal(priority.actual_cost_micros, 1000); assert.equal(priority.reporting_estimated_cost_micros, undefined);
});

test("no upstream estimate without billable token evidence or a token card", () => {
  const model = card("google-gemini", "gemini-4-neon");
  const tokens = { input: 10, output: 5, total: 15, cached: 0, cacheWrite: null, cacheWrite5m: null, cacheWrite1h: null, serviceTier: "standard" };
  const cases = [
    receipt(model, {}, "google.generate_content", "llm.generate", tokens, { billable: false }),
    receipt(model, {}, "google.generate_content", "llm.generate", null),
    receipt(model, {}, "google.generate_content", "llm.generate", { ...tokens, billable: false }),
    receipt({ ...model, pricing: null }, {}, "google.generate_content", "llm.generate", tokens),
  ];
  for (const event of cases) {
    assert.equal(event.reporting_estimated_cost_micros, undefined);
    assert.equal(event.reporting_estimate_reason, undefined);
  }
  assert.equal(cases[0].actual_cost_micros, 0); assert.equal(cases[0].cost_basis, "none");
  assert.equal(cases[1].actual_cost_micros, 1000); assert.equal(cases[1].cost_basis, "policy_fixed");
});
