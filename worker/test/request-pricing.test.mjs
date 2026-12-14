import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { policyRequestCost } from "../../shared/request-pricing.ts";
const { estimateCost } = await import("../proxy-accounting.ts");

test("persistent Responses work has no ordinary single-turn reservation", async () => {
  const { modelRoute } = await import("../provider-catalog.ts");
  const model = modelRoute("openai/gpt-6.3-astra", "llm.responses").model;
  const estimate = (fields, fixed = null) => estimateCost(model, fields, fixed, "llm.responses", { request_format: "openai.responses" });
  const reasoning = { experimental: { persistent: { deadline: "24h" } } };
  const clock = { type: "clock" };
  for (const fields of [{ reasoning }, { tools: [clock] }, { reasoning, tools: [clock] },
    { input: [{ type: "additional_tools", tools: [clock] }] }]) {
    const cost = estimate(fields);
    assert.equal(cost.basis, "unpriced_request");
    assert.equal(cost.pricingGap, "hosted_tool_usage");
  }
  assert.equal(estimate({ reasoning: { effort: "high" }, tools: [{ type: "function", name: "clock" }] }).basis, "manifest_pricing");
  assert.equal(estimate({ reasoning }, 7).basis, "policy_fixed");
});

test("capability tariff precedence includes explicit zero and ignores inherited properties", () => {
  const policy = { requestCostMicros: 7, requestCostsMicros: { "search.web": 0, "llm.responses": 11 } };
  assert.equal(policyRequestCost(policy, "search.web"), 0);
  assert.equal(policyRequestCost(policy, "llm.responses"), 11);
  assert.equal(policyRequestCost(policy, "llm.chat"), 7);
  assert.equal(policyRequestCost({ requestCostsMicros: Object.create({ "search.web": 99 }) }, "search.web"), null);
  for (const [capability, request_format] of [["llm.count_tokens", "anthropic.count_tokens"], ["llm.moderations", "openai.moderations"], ["models.list", "openai.models"]]) {
    const fixed = policyRequestCost({ requestCostsMicros: { [capability]: 42 } }, capability);
    assert.equal(estimateCost(null, {}, fixed, capability, { request_format }).reserveMicros, 0);
  }
});
