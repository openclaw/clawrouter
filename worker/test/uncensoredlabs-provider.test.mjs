import { perRequestAuthority } from "./typescript-setup.mjs";
perRequestAuthority();
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../../scripts/provider-compiler.mjs";
import { continuationAuthority } from "./continuation-authority.mjs";
import { sqlBudgetNamespace } from "./sql-budget-namespace.mjs";
import { attachGrantCredentialNamespace } from "./grant-credential-mock.mjs";
import { accessBytesResponse } from "./access-byte-fixture.mjs";

const { default: worker } = await import("../index.ts");
const { authorityCall } = await import("../authority.ts");
const { configuredUpstream } = await import("../providers.ts");
const { providerModel, snapshot } = await import("../provider-catalog.ts");
const { estimateCost } = await import("../proxy-accounting.ts");
const { validateBudgetReservation } = await import("../accounting.ts");
const { sha256Hex } = await import("../utils.ts");
const { putGrantCredentials } = await import("../grant-credentials.ts");

const manifest = parse(readFileSync(new URL("../../providers/uncensoredlabs.provider.yaml", import.meta.url), "utf8"));
const compiled = compileProviderSnapshot([manifest]);
const provider = compiled.providers[0];
const id = "uncensoredlabs";
const primaryModel = "deepseek-v4.1-flash-1017-abliterated";

const expectedModels = [
  ["deepseek-v4.1-flash-1017-abliterated", "DeepSeek V4.1 Flash 1017 Abliterated", 131072, 120000, 19000, 450000, ["text", "image"], ["none", "low", "high", "max"]],
  ["deepseek-v4.1-flash-abliterated-fast", "DeepSeek V4.1 Flash 1017 Fast Abliterated", 65536, 120000, 25000, 450000, ["text", "image"], ["none", "low", "high", "max"]],
  ["deepseek-v4.1-flash-fast", "DeepSeek V4.1 Flash 1017", 262144, 10000, 2000, 80000, ["text", "image"], ["none", "low", "high", "max"]],
  ["kimi-k3.1-pro-abliterated", "Kimi K3.1 Pro Abliterated", 131072, 1500000, 150000, 3000000, ["text", "image"], ["low", "high", "max"]],
  ["kimi-k3.1-pro", "Kimi K3.1 Pro", 131072, 250000, 150000, 2500000, ["text", "image"], ["low", "high", "max"]],
  ["glm-5.3-abliterated", "GLM-5.3 Abliterated", 131072, 1000000, 150000, 2000000, ["text"], ["low", "high", "max"]],
  ["glm-5.3-flash-abliterated", "GLM-5.3 Flash Abliterated", 131072, 120000, 25000, 500000, ["text", "image"], ["low", "high", "max"]],
  ["qwen4-35b-a3b-abliterated", "Qwen4 35B A3B Abliterated", 131072, 30000, 3000, 120000, ["text", "image"], ["low", "high", "max"]],
  ["minimax-m3.1-flash", "MiniMax M3.1 Flash", 512000, 20000, 2000, 80000, ["text", "image"], ["low", "high", "max"]],
];

const frame = value => `event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`;
const dataFrame = value => `data: ${typeof value === "string" ? value : JSON.stringify(value)}\n\n`;

async function fixture(t, models = null) {
  const bundled = snapshot.providers.find(p => p.id === id);
  assert.ok(bundled, "bundled snapshot must include uncensoredlabs");
  const values = new Map(), pending = [], events = [], sent = [];
  const env = {
    UNCENSOREDLABS_API_KEY: "synthetic-environment-fallback",
    OPENAI_API_KEY: "synthetic-foreign-openai",
    ANTHROPIC_API_KEY: "synthetic-foreign-anthropic",
    ABLITERATION_API_KEY: "synthetic-foreign-abliteration",
    OPENROUTER_API_KEY: "synthetic-foreign-openrouter",
    POLICY_KV: {
      async get(k, type) {
        if (Array.isArray(k)) return new Map(k.map(item => [item, values.get(item) ?? null]));
        const value = values.get(k) ?? null;
        return value !== null && type === "stream" ? accessBytesResponse(JSON.stringify(value)).body : value;
      },
      async put(k, v) { values.set(k, JSON.parse(v)); },
      async list() { return { keys: [], list_complete: true }; },
    },
    BUDGET_LEDGER: sqlBudgetNamespace(t),
    USAGE_QUEUE: { async send(e) { events.push(e); } },
  };
  env.ACCESS_CONTROL = continuationAuthority(t, env);
  attachGrantCredentialNamespace(env, { useExistingAuthority: true, kvValues: values });
  const basePolicy = {
    enabled: true, generation: "fixture", providers: [id], models, tenantId: "fixture",
    monthlyBudgetMicros: 10_000_000, requestCostMicros: null, budgetMode: "reserve", retainRequestContent: false,
  };
  await authorityCall(env, "/policies/initialize-all", [
    { policyId: "metered", policy: basePolicy },
    { policyId: "fixed", policy: { ...basePolicy, requestCostMicros: 7 } },
    { policyId: "foreign", policy: { ...basePolicy, providers: ["openai"] } },
  ]);
  await authorityCall(env, "/credentials/initialize-all", await Promise.all(["metered", "fixed", "foreign"].map(async name => ({
    credentialId: name,
    credential: { enabled: true, secretSha256: await sha256Hex(`fixture-${name}`), policyId: name, policyGeneration: "fixture" },
  }))));
  await authorityCall(env, "/connections/initialize-all", [{ providerId: id, enabled: true }]);
  for (const name of ["metered", "fixed"]) {
    await putGrantCredentials(env, `oauth/${name}/${id}`, {
      provider: id, kind: "api_key", enabled: true, credential: "synthetic-uncensoredlabs-grant",
    });
  }
  const f = {
    env, events, sent,
    reply: () => Response.json({ id: "ok" }),
    call(path, body, key = "metered", extraHeaders = {}) {
      return worker.fetch(new Request(`https://router.example${path}`, {
        method: body == null ? "GET" : "POST",
        headers: {
          authorization: `Bearer clawrouter-live-${key}-fixture-${key}`,
          "content-type": "application/json",
          "anthropic-version": "2023-06-01",
          "anthropic-beta": "fixture-beta",
          "x-api-key": "synthetic-caller-key",
          ...extraHeaders,
        },
        ...(body == null ? {} : { body: JSON.stringify(body) }),
      }), env, { waitUntil: p => pending.push(p) });
    },
    async drain() { while (pending.length) await Promise.all(pending.splice(0)); },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const request = new Request(url, init);
    sent.push(request);
    return f.reply(request);
  });
  t.after(f.drain);
  return f;
}

test("UncensoredLabs manifest compiles all nine catalog models, bounds, and endpoints deterministically", () => {
  assert.equal(provider.id, id);
  assert.equal(provider.display_name, "UncensoredLabs");
  assert.equal(provider.status, "experimental");
  assert.equal(provider.class, "openai_compatible");
  assert.equal(provider.base_urls.default, "https://uncensoredlabs.dev");
  assert.deepEqual(provider.config_keys, ["UNCENSOREDLABS_API_KEY"]);
  assert.deepEqual(provider.routing.nativePrefixes, ["clawrouter-uncensoredlabs", "uncensoredlabs"]);
  assert.deepEqual(provider.routing.modelPrefixes, ["uncensoredlabs/"]);
  assert.deepEqual(provider.endpoints.map(endpoint => endpoint.id), ["chat_completions", "messages", "models_list", "models_retrieve", "responses"]);
  assert.equal(provider.models.length, 9);

  for (const [upstream, displayName, maxOutput, inputRate, cachedRate, outputRate, inputModalities, efforts] of expectedModels) {
    const modelId = `${id}/${upstream}`;
    const model = provider.models.find(entry => entry.id === modelId);
    assert.ok(model, modelId);
    assert.equal(model.upstream, upstream);
    assert.equal(model.displayName, displayName);
    assert.deepEqual(model.capabilities, ["llm.chat", "llm.responses", "llm.messages"]);
    assert.deepEqual(model.supportedReasoningEfforts, efforts);
    assert.equal(model.requestParameters.chat_completions.temperature, "supported");
    assert.equal(model.requestParameters.chat_completions.topP, "supported");
    assert.equal(model.requestParameters.chat_completions.toolCalling, "supported");
    assert.equal(model.requestParameters.chat_completions.defaultReasoningEffort, undefined);
    assert.equal(model.requestParameters.responses.toolCalling, "supported");
    for (const endpointId of ["chat_completions", "responses", "messages"]) {
      const caps = model.nativeCapabilities.endpoints[endpointId];
      assert.deepEqual(caps.input, inputModalities, `${modelId}:${endpointId}`);
      assert.equal(caps.contextWindow, 1048576);
      assert.equal(caps.maxOutputTokens, maxOutput);
      assert.deepEqual(caps.inference, { chat: true });
    }
    assert.equal(model.pricing.effectiveAt, "2026-12-06");
    assert.equal(model.pricing.checkedAt, "2026-12-06");
    assert.equal(model.pricing.source, "https://uncensoredlabs.dev/v1/models");
    assert.equal(model.pricing.settlementBasis, "published_upper_bound");
    assert.equal(model.pricing.inputMicrosPerMillion, inputRate);
    assert.equal(model.pricing.cachedInputMicrosPerMillion, cachedRate);
    assert.equal(model.pricing.outputMicrosPerMillion, outputRate);
    assert.equal(model.pricing.maxInputTokens, 1048576);
    assert.equal(model.pricing.defaultMaxOutputTokens, maxOutput);
    assert.deepEqual(model.endpointPricing, {
      messages: { pricing_ref: "uncensoredlabs-messages-accounting-unqualified", pricing: null },
    });
    assert.deepEqual(compiled.model_index[modelId], {
      provider: id,
      ...Object.fromEntries(Object.entries(model).filter(([key]) => key !== "id")),
    });
  }

  const bundled = snapshot.providers.find(entry => entry.id === id);
  assert.deepEqual(bundled, provider);
});

test("UncensoredLabs credentials stay isolated and opaque models do not inherit catalog facts", () => {
  const foreign = {
    OPENAI_API_KEY: "fixture-openai",
    ANTHROPIC_API_KEY: "fixture-anthropic",
    ABLITERATION_API_KEY: "fixture-abliteration",
    ABLIT_KEY: "fixture-ablit",
    OPENROUTER_API_KEY: "fixture-openrouter",
    VENICE_API_KEY: "fixture-venice",
  };
  assert.throws(() => configuredUpstream(provider, null, foreign), error => error.code === "provider_not_configured");
  const auth = configuredUpstream(provider, null, { ...foreign, UNCENSOREDLABS_API_KEY: "fixture-ul-key" });
  assert.equal(auth.baseUrl, "https://uncensoredlabs.dev");
  assert.equal(auth.headers.get("authorization"), "Bearer fixture-ul-key");

  const chat = provider.endpoints.find(endpoint => endpoint.id === "chat_completions");
  const opaque = providerModel(provider, `${id}/future-unlisted-model`, chat);
  assert.equal(opaque.upstream, "future-unlisted-model");
  assert.equal(opaque.pricing, null);
  assert.equal(opaque.nativeCapabilities, undefined);

  const known = provider.models[0];
  const cost = estimateCost(known, { model: known.id, messages: [{ role: "user", content: "hello" }], max_tokens: 256 }, null, "llm.chat", chat);
  assert.equal(cost.basis, "manifest_pricing");
  assert.equal(validateBudgetReservation("llm.chat", cost, 10_000_000, { monthlyBudgetMicros: 10_000_000 }), true);
});

for (const route of ["unified", "native", "manifest"]) {
  for (const stream of [false, true]) {
    test(`UncensoredLabs ${route} Chat Completions ${stream ? "SSE" : "JSON"} preserves tools/reasoning and settles upper-bound tokens`, async t => {
      const f = await fixture(t);
      const body = {
        model: route === "native" ? primaryModel : `${id}/${primaryModel}`,
        stream,
        ...(stream ? { stream_options: { include_usage: true } } : {}),
        max_tokens: 128,
        reasoning_effort: "high",
        messages: [
          { role: "assistant", content: null, reasoning_content: "synthetic-reasoning",
            tool_calls: [{ id: "call_1", type: "function", function: { name: "lookup", arguments: "{}" } }] },
          { role: "tool", tool_call_id: "call_1", content: "synthetic-tool-result" },
        ],
      };
      const chatResult = {
        id: "chatcmpl_fixture",
        object: "chat.completion",
        model: primaryModel,
        choices: [{ index: 0, message: { role: "assistant", content: "synthetic-answer" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 400 }, completion_tokens: 200, total_tokens: 1200 },
      };
      const sseWire = dataFrame({ id: "chatcmpl_fixture", object: "chat.completion.chunk", model: primaryModel, choices: [{ index: 0, delta: { content: "synthetic-answer" }, finish_reason: null }] })
        + dataFrame({ id: "chatcmpl_fixture", object: "chat.completion.chunk", model: primaryModel, choices: [], usage: chatResult.usage })
        + dataFrame("[DONE]");
      let upstreamError;
      f.reply = async request => {
        try {
          assert.equal(request.url, "https://uncensoredlabs.dev/v1/chat/completions");
          assert.equal(request.headers.get("authorization"), "Bearer synthetic-uncensoredlabs-grant");
          assert.equal(request.headers.get("x-api-key"), null);
          assert.deepEqual(await request.json(), { ...body, model: primaryModel });
          if (!stream) return Response.json(chatResult);
          return new Response(sseWire, { headers: { "content-type": "text/event-stream" } });
        } catch (error) { upstreamError = error; throw error; }
      };
      const path = route === "unified" ? "/v1/chat/completions" : route === "native" ? `/v1/native/${id}/v1/chat/completions` : `/v1/proxy/${id}/chat_completions`;
      const response = await f.call(path, route === "manifest" ? { body } : body);
      assert.ifError(upstreamError);
      assert.equal(response.status, 200, await response.clone().text());
      if (stream) assert.equal(await response.text(), sseWire);
      else assert.deepEqual(await response.json(), chatResult);
      await f.drain();
      assert.equal(f.sent.length, 1);
      const [event] = f.events.filter(e => e.type === "clawrouter.usage.v1");
      assert.equal(event.status, "success");
      assert.equal(event.provider, id);
      assert.deepEqual([event.input_tokens, event.cached_input_tokens, event.output_tokens], [1000, 400, 200]);
      // 600 uncached @ 120000/1M (72) + 400 cached @ 19000/1M (7.6) + 200 out @ 450000/1M (90) => 169.6 => ceil 170 micros.
      assert.equal(event.actual_cost_micros, 170);
      assert.equal(event.cost_basis, "manifest_rate_upper_bound");
      assert.doesNotMatch(JSON.stringify(event), /synthetic-(?:reasoning|tool-result|answer|uncensoredlabs-grant)/);
    });
  }
}

for (const route of ["unified", "native", "manifest"]) {
  for (const stream of [false, true]) {
    test(`UncensoredLabs ${route} stateless Responses ${stream ? "SSE" : "JSON"} forwards cleanly`, async t => {
      const f = await fixture(t);
      const body = {
        model: route === "native" ? primaryModel : `${id}/${primaryModel}`,
        input: "synthetic-prompt",
        store: false,
        stream,
        max_output_tokens: 64,
      };
      const responsesResult = {
        id: "resp_fixture",
        object: "response",
        status: "completed",
        model: primaryModel,
        output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "synthetic-reply" }] }],
        usage: { input_tokens: 500, input_tokens_details: { cached_tokens: 0 }, output_tokens: 100, total_tokens: 600 },
      };
      const sseWire = frame({ type: "response.output_text.delta", delta: "synthetic-reply" })
        + frame({ type: "response.completed", response: responsesResult });
      let upstreamError;
      f.reply = async request => {
        try {
          assert.equal(request.url, "https://uncensoredlabs.dev/v1/responses");
          assert.equal(request.headers.get("authorization"), "Bearer synthetic-uncensoredlabs-grant");
          assert.deepEqual(await request.json(), { ...body, model: primaryModel });
          if (!stream) return Response.json(responsesResult);
          return new Response(sseWire, { headers: { "content-type": "text/event-stream" } });
        } catch (error) { upstreamError = error; throw error; }
      };
      const path = route === "unified" ? "/v1/responses" : route === "native" ? `/v1/native/${id}/v1/responses` : `/v1/proxy/${id}/responses`;
      const response = await f.call(path, route === "manifest" ? { body } : body);
      assert.ifError(upstreamError);
      assert.equal(response.status, 200, await response.clone().text());
      if (stream) assert.equal(await response.text(), sseWire);
      else assert.deepEqual(await response.json(), responsesResult);
      await f.drain();
      assert.equal(f.sent.length, 1);
      const [event] = f.events.filter(e => e.type === "clawrouter.usage.v1");
      assert.equal(event.status, "success");
      assert.equal(event.cost_basis, "manifest_rate_upper_bound");
      // 500 in @ 120000/1M (60) + 100 out @ 450000/1M (45) => 105 micros.
      assert.equal(event.actual_cost_micros, 105);
    });
  }
}

for (const manifestMode of [false, true]) {
  for (const stream of [false, true]) {
    test(`UncensoredLabs ${manifestMode ? "manifest" : "native"} Anthropic Messages ${stream ? "SSE" : "JSON"} preserves headers and replay`, async t => {
      const f = await fixture(t);
      const messagesResult = {
        id: "msg_fixture",
        type: "message",
        role: "assistant",
        model: primaryModel,
        content: [{ type: "text", text: "synthetic-answer" }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 20 },
      };
      const body = {
        model: manifestMode ? `${id}/${primaryModel}` : primaryModel,
        max_tokens: 256,
        stream,
        messages: [
          { role: "assistant", content: [{ type: "thinking", thinking: "synthetic-thought", signature: "synthetic-sig" }, { type: "tool_use", id: "tool_1", name: "lookup", input: {} }] },
          { role: "user", content: [{ type: "tool_result", tool_use_id: "tool_1", content: "synthetic-result" }] },
        ],
        tools: [{ name: "lookup", input_schema: { type: "object", properties: {} } }],
      };
      const sseWire = frame({ type: "message_start", message: { ...messagesResult, content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 0 } } })
        + frame({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "synthetic-answer" } })
        + frame({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } })
        + frame({ type: "message_stop" });
      let upstreamError;
      f.reply = async request => {
        try {
          assert.equal(request.url, "https://uncensoredlabs.dev/v1/messages");
          assert.equal(request.headers.get("authorization"), "Bearer synthetic-uncensoredlabs-grant");
          assert.equal(request.headers.get("x-api-key"), null);
          assert.equal(request.headers.get("anthropic-version"), "2023-06-01");
          assert.equal(request.headers.get("anthropic-beta"), "fixture-beta");
          assert.deepEqual(await request.json(), { ...body, model: primaryModel });
          if (!stream) return Response.json(messagesResult);
          return new Response(sseWire, { headers: { "content-type": "text/event-stream" } });
        } catch (error) { upstreamError = error; throw error; }
      };
      const response = await f.call(
        manifestMode ? `/v1/proxy/${id}/messages` : `/v1/native/${id}/v1/messages`,
        manifestMode ? { body } : body,
        "fixed",
      );
      assert.ifError(upstreamError);
      assert.equal(response.status, 200, await response.clone().text());
      if (stream) assert.equal(await response.text(), sseWire);
      else assert.deepEqual(await response.json(), messagesResult);
      await f.drain();
      assert.equal(f.sent.length, 1);
      const [event] = f.events.filter(e => e.type === "clawrouter.usage.v1");
      assert.equal(event.status, "success");
      assert.deepEqual([event.input_tokens, event.output_tokens], [100, 20]);
      assert.equal(event.actual_cost_micros, 7);
      assert.equal(event.cost_basis, "policy_fixed");
    });
  }
}

for (const restricted of [false, true]) {
  test(`UncensoredLabs ${restricted ? "restricted" : "unrestricted"} model list and retrieve preserve policy filtering with zero charge`, async t => {
    const f = await fixture(t, restricted ? [`${id}/${primaryModel}`] : null);
    const visible = { id: primaryModel, object: "model", context_length: 1048576 };
    const hidden = { id: "glm-5.3-abliterated", object: "model", context_length: 1048576 };
    f.reply = request => {
      assert.equal(request.method, "GET");
      assert.equal(request.headers.get("authorization"), "Bearer synthetic-uncensoredlabs-grant");
      assert.equal(request.headers.get("x-api-key"), null);
      if (request.url === "https://uncensoredlabs.dev/v1/models") return Response.json({ object: "list", data: [visible, hidden] });
      if (request.url === `https://uncensoredlabs.dev/v1/models/${primaryModel}`) return Response.json(visible);
      if (request.url === "https://uncensoredlabs.dev/v1/models/glm-5.3-abliterated") return Response.json(hidden);
      assert.fail(`unexpected URL ${request.url}`);
    };
    for (const manifestMode of [false, true]) {
      const listed = await f.call(manifestMode ? `/v1/proxy/${id}/models_list` : `/v1/native/${id}/v1/models`, manifestMode ? {} : undefined);
      assert.equal(listed.status, 200, await listed.clone().text());
      assert.deepEqual(await listed.json(), { object: "list", data: restricted ? [visible] : [visible, hidden] });
      assert.match(listed.headers.get("cache-control"), /private, no-store/);
    }
    const retrieved = await f.call(`/v1/native/${id}/v1/models/${primaryModel}`);
    assert.equal(retrieved.status, 200, await retrieved.clone().text());
    assert.deepEqual(await retrieved.json(), visible);

    const other = await f.call(`/v1/native/${id}/v1/models/glm-5.3-abliterated`);
    assert.equal(other.status, restricted ? 403 : 200, await other.clone().text());
    await f.drain();
    for (const reservation of f.env.BUDGET_LEDGER.get("fixture:metered").reservations()) {
      assert.equal(reservation.reserved_micros, 0);
    }
    const events = f.events.filter(e => e.type === "clawrouter.usage.v1");
    assert.ok(events.length >= 3);
    for (const event of events) assert.equal(event.actual_cost_micros, 0);
  });
}

test("UncensoredLabs enforces policy boundaries, unpriced opaque guard, stateless Responses boundary, and malformed discovery rejection", async t => {
  const f = await fixture(t);
  assert.equal((await f.call(`/v1/native/${id}/v1/chat/completions`, { model: primaryModel, messages: [] }, "foreign")).status, 403);
  assert.equal((await f.call(`/v1/native/${id}/v1/chat/completions`, { model: "unlisted-opaque", messages: [] }, "metered")).status, 400);
  // Messages carries an explicit unpriced endpoint contract; hard budgets without a fixed charge reject before egress.
  assert.equal((await f.call(`/v1/native/${id}/v1/messages`, { model: primaryModel, max_tokens: 16, messages: [] }, "metered")).status, 400);
  // Stateful Responses retrieve/cancel and double-version paths are not declared.
  assert.equal((await f.call(`/v1/native/${id}/v1/responses/resp_1`)).status, 404);
  assert.equal((await f.call(`/v1/native/${id}/v1/v1/messages`, { model: primaryModel, max_tokens: 16, messages: [] })).status, 404);
  assert.equal(f.sent.length, 0);

  // Unlisted opaque model works with an explicit fixed policy charge.
  f.reply = () => Response.json({ id: "chatcmpl_opaque", object: "chat.completion", model: "unlisted-opaque", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
  const opaqueResp = await f.call(`/v1/native/${id}/v1/chat/completions`, { model: "unlisted-opaque", messages: [] }, "fixed");
  assert.equal(opaqueResp.status, 200, await opaqueResp.clone().text());

  // Malformed discovery payload returns 502.
  f.reply = () => Response.json({ object: "wrong", data: [] });
  const badModels = await f.call(`/v1/native/${id}/v1/models`);
  assert.equal(badModels.status, 502);
  assert.equal((await badModels.json()).error.code, "invalid_model_discovery_response");

  // Streamed SSE error retains error identity without fabricated usage.
  f.reply = () => new Response(frame({ type: "error", error: { type: "overloaded_error", message: "synthetic-upstream-error" } }), { headers: { "content-type": "text/event-stream" } });
  const errResp = await f.call(`/v1/native/${id}/v1/messages`, { model: primaryModel, max_tokens: 16, messages: [], stream: true }, "fixed");
  assert.match(await errResp.text(), /overloaded_error/);

  // Client cancellation aborts upstream reader without fabricated usage.
  let cancelled = false;
  f.reply = () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(frame({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "fixture" } }))); },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
  const streamResp = await f.call(`/v1/native/${id}/v1/messages`, { model: primaryModel, max_tokens: 16, messages: [], stream: true }, "fixed");
  assert.equal(streamResp.status, 200);
  const reader = streamResp.body.getReader();
  await reader.read();
  await reader.cancel();
  await f.drain();
  assert.equal(cancelled, true);

  const usageEvents = f.events.filter(e => e.type === "clawrouter.usage.v1");
  assert.ok(usageEvents.some(e => e.status === "provider_error" && e.total_tokens === null));
  assert.ok(usageEvents.some(e => e.status === "client_error" && e.total_tokens === null));
});

test("UncensoredLabs catalog advertises nativeBaseUrl and policy-eligible routes", async t => {
  const f = await fixture(t, [`${id}/${primaryModel}`]);
  const fixedCatalog = await (await f.call("/v1/catalog", null, "fixed")).json();
  const fixedVisible = fixedCatalog.providers.find(entry => entry.id === id);
  assert.ok(fixedVisible);
  assert.equal(fixedVisible.nativeBaseUrl, `/v1/native/${id}`);
  assert.deepEqual(
    fixedVisible.routes.map(route => [route.endpoint, route.path, route.requestFormat]).sort(([a], [b]) => a.localeCompare(b)),
    [
      ["chat_completions", "/v1/chat/completions", "openai.chat_completions"],
      ["messages", "/v1/messages", "anthropic.messages"],
      ["models_list", "/v1/models", "openai.models"],
      ["models_retrieve", "/v1/models/${model_id}", "openai.models"],
      ["responses", "/v1/responses", "openai.responses"],
    ],
  );
  const meteredCatalog = await (await f.call("/v1/catalog", null, "metered")).json();
  const meteredVisible = meteredCatalog.providers.find(entry => entry.id === id);
  assert.deepEqual(
    meteredVisible.routes.map(route => route.endpoint).sort(),
    ["chat_completions", "models_list", "models_retrieve", "responses"],
  );
  assert.equal(f.sent.length, 0);
});
