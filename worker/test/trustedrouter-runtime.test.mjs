import { perRequestAuthority } from "./typescript-setup.mjs";
perRequestAuthority();
import assert from "node:assert/strict";
import test from "node:test";
import { continuationAuthority } from "./continuation-authority.mjs";
import { sqlBudgetNamespace } from "./sql-budget-namespace.mjs";
import { attachGrantCredentialNamespace } from "./grant-credential-mock.mjs";
import { accessBytesResponse } from "./access-byte-fixture.mjs";

const { default: worker } = await import("../index.ts");
const { authorityCall } = await import("../authority.ts");
const { configuredUpstream } = await import("../providers.ts");
const { providerById } = await import("../provider-catalog.ts");
const { catalogResponse, modelsResponse } = await import("../discovery.ts");
const { sha256Hex } = await import("../utils.ts");
const { putGrantCredentials } = await import("../grant-credentials.ts");

const id = "trustedrouter";
const pools = [
  "trustedrouter/auto",
  "trustedrouter/zdr",
  "trustedrouter/e2e",
  "trustedrouter/fast",
  "trustedrouter/cheap",
  "trustedrouter/free",
];
const usage = { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 };
const chatResult = (model) => ({
  id: "chatcmpl_fixture",
  object: "chat.completion",
  created: 1796074725,
  model,
  choices: [{ index: 0, message: { role: "assistant", content: "synthetic-answer" }, finish_reason: "stop" }],
  usage,
});
const sseFrame = (value) => `data: ${JSON.stringify(value)}\n\n`;

async function fixture(t, { configured = true, models = null } = {}) {
  const values = new Map();
  const pending = [];
  const events = [];
  const sent = [];
  const env = {
    OPENROUTER_API_KEY: "synthetic-foreign-openrouter",
    OPENAI_API_KEY: "synthetic-foreign-openai",
    ANTHROPIC_API_KEY: "synthetic-foreign-anthropic",
    ...(configured ? { TRUSTEDROUTER_API_KEY: "synthetic-env-fallback" } : {}),
    POLICY_KV: {
      async get(k, type) {
        if (Array.isArray(k)) return new Map(k.map((key) => [key, values.get(key) ?? null]));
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
    enabled: true,
    generation: "fixture",
    providers: [id],
    models,
    tenantId: "fixture",
    monthlyBudgetMicros: 100,
    requestCostMicros: 7,
    budgetMode: "reserve",
    retainRequestContent: false,
  };
  await authorityCall(env, "/policies/initialize-all", [
    { policyId: "paid", policy: basePolicy },
    { policyId: "unpriced", policy: { ...basePolicy, requestCostMicros: null } },
    { policyId: "unmetered", policy: { ...basePolicy, monthlyBudgetMicros: null, requestCostMicros: null } },
    { policyId: "foreign", policy: { ...basePolicy, providers: ["openai"] } },
  ]);
  await authorityCall(env, "/credentials/initialize-all", await Promise.all(["paid", "unpriced", "unmetered", "foreign"].map(async (keyId) => ({
    credentialId: keyId,
    credential: { enabled: true, secretSha256: await sha256Hex(`fixture-${keyId}`), policyId: keyId, policyGeneration: "fixture" },
  }))));
  await authorityCall(env, "/connections/initialize-all", [
    { providerId: id, enabled: true },
    { providerId: "openai", enabled: true },
  ]);
  if (configured) {
    await putGrantCredentials(env, `oauth/paid/${id}`, { provider: id, kind: "api_key", enabled: true, credential: "synthetic-gateway-key" });
    await putGrantCredentials(env, `oauth/unmetered/${id}`, { provider: id, kind: "api_key", enabled: true, credential: "synthetic-gateway-key" });
  }
  const f = {
    env,
    events,
    sent,
    reply: (request) => Response.json(chatResult("trustedrouter/auto")),
    call(path, body = null, key = "paid") {
      return worker.fetch(new Request(`https://router.example${path}`, {
        method: body == null ? "GET" : "POST",
        headers: {
          authorization: `Bearer clawrouter-live-${key}-fixture-${key}`,
          ...(body == null ? {} : { "content-type": "application/json" }),
        },
        ...(body == null ? {} : { body: JSON.stringify(body) }),
      }), env, { waitUntil: (p) => pending.push(p) });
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

test("TrustedRouter snapshot entry does not substitute foreign keys or invent prices", () => {
  const provider = providerById(id);
  assert.ok(provider, "trustedrouter must be registered in the compiled provider snapshot");
  assert.throws(
    () => configuredUpstream(provider, null, { OPENROUTER_API_KEY: "synthetic-openrouter", OPENAI_API_KEY: "synthetic-openai", ANTHROPIC_API_KEY: "synthetic-anthropic" }),
    (error) => error.code === "provider_not_configured",
  );
  assert.deepEqual(provider.models.map((m) => [m.id, m.upstream]), pools.map((pool) => [pool, pool]));
  assert.ok(provider.models.every((m) => m.pricing === null && m.nativeCapabilities === undefined));
});

for (const route of ["unified", "native"]) {
  for (const stream of [false, true]) {
    test(`TrustedRouter ${route} Chat ${stream ? "SSE" : "JSON"} preserves routing pool IDs, replay, and fixed budget settlement`, async (t) => {
      const f = await fixture(t);
      const model = "trustedrouter/zdr";
      const messages = [
        { role: "user", content: "synthetic-question" },
        {
          role: "assistant",
          content: null,
          reasoning_content: "synthetic-reasoning",
          tool_calls: [{ id: "call_fixture", type: "function", function: { name: "lookup", arguments: "{}" } }],
        },
        { role: "tool", tool_call_id: "call_fixture", content: "synthetic-result" },
      ];
      const body = { model, stream, ...(stream ? { stream_options: { include_usage: true } } : {}), messages };
      const wire = sseFrame({ id: "chatcmpl_fixture", object: "chat.completion.chunk", model, choices: [{ index: 0, delta: { role: "assistant", content: "synthetic-answer" }, finish_reason: null }] })
        + sseFrame({ id: "chatcmpl_fixture", object: "chat.completion.chunk", model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage })
        + "data: [DONE]\n\n";
      let upstreamError;
      f.reply = async (request) => {
        try {
          assert.equal(request.url, "https://api.trustedrouter.com/v1/chat/completions");
          assert.equal(request.headers.get("authorization"), "Bearer synthetic-gateway-key");
          assert.deepEqual(await request.json(), body);
          assert.equal(f.env.BUDGET_LEDGER.get("fixture:paid").reservations()[0].reserved_micros, 7);
          if (!stream) return Response.json(chatResult(model));
          const bytes = new TextEncoder().encode(wire);
          let offset = 0;
          return new Response(new ReadableStream({
            pull(controller) {
              if (offset === bytes.length) controller.close();
              else {
                const end = Math.min(offset + 11, bytes.length);
                controller.enqueue(bytes.slice(offset, end));
                offset = end;
              }
            },
          }), { headers: { "content-type": "text/event-stream" } });
        } catch (error) {
          upstreamError = error;
          throw error;
        }
      };
      const path = route === "unified" ? "/v1/chat/completions" : `/v1/native/${id}/chat/completions`;
      const response = await f.call(path, body);
      assert.ifError(upstreamError);
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal(response.headers.get("x-clawrouter-upstream-provider"), id);
      if (stream) assert.equal(await response.text(), wire);
      else assert.deepEqual(await response.json(), chatResult(model));
      await f.drain();
      assert.equal(f.sent.length, 1);
      const rows = f.events.filter((e) => e.type === "clawrouter.usage.v1");
      assert.equal(rows.length, 1);
      assert.equal(rows[0].status, "success");
      assert.equal(rows[0].provider, id);
      assert.deepEqual([rows[0].input_tokens, rows[0].output_tokens, rows[0].total_tokens], [42, 18, 60]);
      assert.equal(rows[0].actual_cost_micros, 7);
      assert.doesNotMatch(JSON.stringify(rows), /synthetic-(?:question|reasoning|result|answer|gateway-key)/);
      const reservations = f.env.BUDGET_LEDGER.get("fixture:paid").reservations();
      assert.equal(reservations.length, 1);
      assert.equal(reservations[0].settled, 1);
    });
  }
}

test("TrustedRouter routes all bundled pools and opaque vendor/model passthrough without stripping native IDs", async (t) => {
  const f = await fixture(t);
  const seen = [];
  f.reply = async (request) => {
    const payload = await request.json();
    seen.push({ url: request.url, model: payload.model });
    return Response.json(chatResult(payload.model));
  };
  for (const pool of pools) {
    const res = await f.call("/v1/chat/completions", { model: pool, messages: [{ role: "user", content: "ping" }] }, "unmetered");
    assert.equal(res.status, 200, pool);
    await res.text();
  }
  const unifiedPassthrough = await f.call("/v1/chat/completions", { model: "trustedrouter/anthropic/claude-sonnet-4.6", messages: [{ role: "user", content: "ping" }] }, "unmetered");
  assert.equal(unifiedPassthrough.status, 200);
  await unifiedPassthrough.text();

  const nativeVendor = await f.call(`/v1/native/${id}/chat/completions`, { model: "anthropic/claude-sonnet-4.6", messages: [{ role: "user", content: "ping" }] }, "unmetered");
  assert.equal(nativeVendor.status, 200);
  await nativeVendor.text();

  const nativePool = await f.call(`/v1/native/${id}/chat/completions`, { model: "trustedrouter/confidential", messages: [{ role: "user", content: "ping" }] }, "unmetered");
  assert.equal(nativePool.status, 200);
  await nativePool.text();

  await f.drain();
  assert.deepEqual(seen, [
    ...pools.map((model) => ({ url: "https://api.trustedrouter.com/v1/chat/completions", model })),
    { url: "https://api.trustedrouter.com/v1/chat/completions", model: "anthropic/claude-sonnet-4.6" },
    { url: "https://api.trustedrouter.com/v1/chat/completions", model: "anthropic/claude-sonnet-4.6" },
    { url: "https://api.trustedrouter.com/v1/chat/completions", model: "trustedrouter/confidential" },
  ]);
});

test("TrustedRouter enforces policy scope and hard-budget fixed pricing before upstream egress", async (t) => {
  const f = await fixture(t);
  const body = { model: "trustedrouter/auto", messages: [{ role: "user", content: "hi" }] };
  assert.equal((await f.call("/v1/chat/completions", body, "foreign")).status, 403);
  assert.equal((await f.call("/v1/chat/completions", body, "unpriced")).status, 400);
  assert.equal((await f.call(`/v1/native/${id}/chat/completions`, body, "unpriced")).status, 400);
  assert.equal(f.sent.length, 0);
});

test("unconfigured TrustedRouter reports missing TRUSTEDROUTER_API_KEY and hides models without affecting health", async (t) => {
  const f = await fixture(t, { configured: false });
  const health = await worker.fetch(new Request("https://router.example/v1/health"), f.env, {});
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
  const keyRequest = new Request("https://router.example/v1/catalog", {
    headers: { authorization: "Bearer clawrouter-live-unmetered-fixture-unmetered" },
  });
  const catalog = await (await catalogResponse(keyRequest, f.env)).json();
  const view = catalog.providers.find((p) => p.id === id);
  assert.ok(view);
  assert.equal(view.executable, false);
  assert.deepEqual(view.models, []);
  assert.deepEqual(view.routes, []);
  assert.deepEqual(view.readiness.missingConfig, ["TRUSTEDROUTER_API_KEY"]);
  assert.ok(view.offers.length > 0 && view.offers.every((offer) => !offer.eligible && offer.reasonCode === "provider_not_configured"));
  const models = await (await modelsResponse(keyRequest, f.env)).json();
  assert.equal(models.data.some((m) => m.id.startsWith(`${id}/`)), false);
  assert.equal(f.sent.length, 0);
});

test("configured TrustedRouter advertises all six routing pools and native/unified Chat offers", async (t) => {
  const f = await fixture(t, { configured: true });
  const keyRequest = new Request("https://router.example/v1/catalog", {
    headers: { authorization: "Bearer clawrouter-live-paid-fixture-paid" },
  });
  const catalog = await (await catalogResponse(keyRequest, f.env)).json();
  const view = catalog.providers.find((p) => p.id === id);
  assert.ok(view);
  assert.equal(view.executable, true);
  assert.equal(view.nativeBaseUrl, `/v1/native/${id}`);
  assert.deepEqual(view.models.map((m) => m.id), pools);
  assert.ok(view.offers.some((offer) => offer.modelId === "trustedrouter/auto" && offer.routeKind === "unified" && offer.route === "/v1/chat/completions" && offer.eligible));
  assert.ok(view.offers.some((offer) => offer.modelId === "trustedrouter/auto" && offer.routeKind === "native" && offer.route === `/v1/native/${id}/chat/completions` && offer.eligible));
  const models = await (await modelsResponse(keyRequest, f.env)).json();
  assert.deepEqual(models.data.map((m) => m.id), pools);
  assert.equal(f.sent.length, 0);
});
