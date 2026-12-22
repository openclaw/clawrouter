import assert from "node:assert/strict";
import test from "node:test";
import { fixture, grantKey } from "./managed-runtime-fixture.mjs";
import { putGrantCredentials } from "../grant-credentials.ts";

const messages = [
  { role: "user", content: "Start." },
  { role: "assistant", content: [{ type: "thinking", thinking: "Earlier.", signature: "synthetic-signature" }, { type: "text", text: "First." }] },
  { role: "user", content: "Continue." },
];
const usage = { input_tokens: 1000, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 2000,
  cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 1000 },
  speed: "standard", inference_geo: "global", service_tier: "standard" };

async function setup(t, id, subscription = false) {
  const f = await fixture(t, { providerId: "anthropic", compiledProvider: true, fixed: null });
  f.policy.monthlyBudgetMicros = 20_000_000;
  f.policy.models = [id];
  await f.authority("/policies/put", { policyId: "fixture", policy: f.policy });
  await f.authority("/connections/put", { providerId: "anthropic", enabled: true, monthlyBudgetMicros: 20_000_000 });
  if (subscription) await putGrantCredentials(f.env, grantKey, { provider: "anthropic", kind: "subscription", enabled: true,
    accessToken: "synthetic-subscription-token", expiresAt: "2099-01-01T00:00:00.000Z", maintenance: { keepWarm: false } });
  else f.env.ANTHROPIC_API_KEY = "synthetic-api-key";
  return f;
}

function stream(message) {
  return [
    { type: "message_start", message: { ...message, stop_reason: null, stop_details: null, usage: { ...message.usage, output_tokens: 0 } } },
    { type: "message_delta", delta: { stop_reason: message.stop_reason, stop_details: message.stop_details }, usage: { output_tokens: message.usage.output_tokens } },
    { type: "message_stop" },
  ].map(event => "data: " + JSON.stringify(event) + "\n\n").join("");
}

const sse = wire => new Response(wire, { headers: { "content-type": "text/event-stream" } });

for (const [model, globalCost, usCost, refusalCost] of [["claude-opus-5-6", 17_400, 19_140, 4_000], ["claude-sonnet-5-6", 8_700, 9_570, 2_000]]) {
  const id = "anthropic/" + model;
  const body = { model: id, messages, max_tokens: 128, thinking: { type: "adaptive" }, output_config: { effort: "xhigh" } };
  const message = { type: "message", id: "msg_fixture", role: "assistant", model, content: [], stop_reason: "end_turn", usage };
  for (const subscription of [false, true]) test(model + " discovery, Messages and free counting via " + (subscription ? "subscription" : "API"), async t => {
    const f = await setup(t, id, subscription);
    const catalog = await (await f.call("/v1/catalog", null)).json();
    const provider = catalog.providers.find(row => row.id === "anthropic");
    assert.deepEqual(provider.models.map(row => row.id), [id]);
    const card = provider.models[0];
    assert.deepEqual(card.supportedReasoningEfforts, ["low", "medium", "high", "xhigh", "max"]);
    for (const endpoint of ["messages", "count_tokens"]) {
      const facts = card.nativeCapabilities.endpoints[endpoint];
      assert.deepEqual(facts.input, ["text", "image"]);
      assert.equal(facts.contextWindow, 1_000_000);
      assert.equal(facts.maxOutputTokens, endpoint === "messages" ? 128_000 : undefined);
      const offer = provider.offers.find(row => row.modelId === id && row.endpoint === endpoint);
      assert.equal(offer.eligible, true);
      assert.deepEqual(offer.productOffers.map(row => row.productId), [subscription ? "claude-subscription" : "platform-api"]);
    }
    const listed = await (await f.call("/v1/models", null, { headers: { "anthropic-version": "2023-06-01" } })).json();
    assert.deepEqual(listed.data.map(row => [row.id, row.max_input_tokens, row.max_tokens]), [[id, 1_000_000, 128_000]]);
    assert.equal(f.sent.length, 0);
    f.upstream = () => Response.json(message);
    const response = await f.call("/v1/messages", body);
    assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(await response.json(), message);
    const sent = f.sent[0];
    assert.equal(sent.url, "https://api.anthropic.com/v1/messages");
    assert.equal(sent.headers.has("authorization"), subscription);
    assert.equal(sent.headers.has("x-api-key"), !subscription);
    const { system, ...wire } = await sent.json();
    assert.deepEqual(wire, { ...body, model });
    if (subscription) assert.match(system[0].text, /cc_version=2[.]1[.]288;/);
    else assert.equal(system, undefined);
    f.upstream = () => Response.json({ input_tokens: 100 });
    const counted = await f.call("/v1/native/anthropic/v1/messages/count_tokens", { model, messages });
    assert.deepEqual(await counted.json(), { input_tokens: 100 });
    assert.equal(f.sent[1].url, "https://api.anthropic.com/v1/messages/count_tokens");
    assert.equal((await f.sent[1].json()).model, model);
    await f.drain();
    const events = await f.events();
    const generation = events.find(row => row.capability === "llm.messages");
    assert.equal(generation.model, id);
    assert.equal(generation.pricing_ref, "anthropic-" + model + "-standard-2026-12-21");
    assert.equal(generation.actual_cost_micros, globalCost);
    assert.equal(events.find(row => row.capability === "llm.count_tokens").actual_cost_micros, 0);
  });

  test(model + " preserves streaming bytes and prices all cache buckets at the served US rate", async t => {
    const f = await setup(t, id);
    const wire = stream({ ...message, usage: { ...usage, inference_geo: "us" } });
    f.upstream = () => sse(wire);
    const response = await f.call("/v1/proxy/anthropic/messages", { body: { ...body, stream: true } });
    assert.equal(await response.text(), wire);
    assert.equal((await f.sent[0].json()).model, model);
    await f.drain();
    assert.equal((await f.events())[0].actual_cost_micros, usCost);
  });

  test(model + " does not reserve a standard call for unpriced modifiers or server-side retries", async t => {
    const f = await setup(t, id);
    for (const extra of [{ speed: "fast" }, { service_tier: "priority" }, { inference_geo: "unknown" },
      { fallbacks: "default" }, { fallbacks: [{ model: model.replace(/6$/, "5") }] }]) {
      const response = await f.call("/v1/messages", { ...body, ...extra });
      assert.equal(response.status, 400, await response.clone().text());
      assert.equal(response.headers.get("x-clawrouter-error-code"), "pricing_required");
    }
    assert.equal(f.sent.length, 0);
    await f.drain();
  });

  test(model + " keeps passthrough and fixed-price fallbacks without estimating the requested rate", async t => {
    const f = await setup(t, id);
    f.policy.monthlyBudgetMicros = null;
    await f.authority("/connections/put", { providerId: "anthropic", enabled: true, monthlyBudgetMicros: null });
    f.upstream = () => Response.json({ ...message, model: model.replace(/6$/, "5") });
    for (const fixed of [null, 500]) {
      f.policy.requestCostMicros = fixed;
      await f.authority("/policies/put", { policyId: "fixture", policy: f.policy });
      const response = await f.call("/v1/messages", { ...body, fallbacks: "default" });
      assert.equal(response.status, 200, await response.clone().text());
      await response.text();
      assert.equal((await f.sent.at(-1).json()).fallbacks, "default");
      await f.drain();
      const [event] = await f.events();
      assert.equal(event.cost_basis, fixed == null ? "unpriced_usage" : "policy_fixed");
      assert.equal(event.actual_cost_micros, fixed ?? 0);
      assert.equal(event.reporting_estimated_cost_micros ?? null, null);
      f.advance(1);
    }
  });

  for (const streaming of [false, true]) {
    test(model + " does not settle a different model at the requested rate, stream=" + streaming, async t => {
      const f = await setup(t, id);
      const other = { ...message, model: model.replace(/6$/, "5") };
      f.upstream = () => streaming ? sse(stream(other)) : Response.json(other);
      const response = await f.call("/v1/messages", { ...body, stream: streaming });
      assert.equal(response.status, streaming ? 200 : 502);
      assert.match(await response.text(), /pricing could not be verified/);
      await f.drain();
      const [event] = await f.events();
      assert.equal(event.cost_basis, "unpriced_usage");
      assert.equal(event.actual_cost_micros, event.reserved_cost_micros);
    });

    test(model + " early refusals use the reported category, stream=" + streaming, async t => {
      const f = await setup(t, id);
      for (const [category, cost] of [["reasoning_extraction", refusalCost], ["general_harms", 0]]) {
        const refusal = { ...message, stop_reason: "refusal", stop_details: { type: "refusal", category },
          usage: { input_tokens: 1000, output_tokens: 0, inference_geo: "global" } };
        f.upstream = () => streaming ? sse(stream(refusal)) : Response.json(refusal);
        const response = await f.call("/v1/messages", { ...body, stream: streaming });
        assert.equal(response.status, 200);
        await response.text();
        await f.drain();
        assert.equal((await f.events())[0].actual_cost_micros, cost);
        f.advance(1);
      }
    });
  }
}
