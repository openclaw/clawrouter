import { perRequestAuthority } from "./typescript-setup.mjs";
perRequestAuthority();
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { continuationAuthority } from "./continuation-authority.mjs";
import { sqlBudgetNamespace } from "./sql-budget-namespace.mjs";
import { attachGrantCredentialNamespace } from "./grant-credential-mock.mjs";
import { accessBytesResponse } from "./access-byte-fixture.mjs";
const { default: worker } = await import("../index.ts");
const { authorityCall } = await import("../authority.ts");
const { configuredUpstream } = await import("../providers.ts"); const { snapshot } = await import("../provider-catalog.ts");
const { sha256Hex } = await import("../utils.ts");
const { putGrantCredentials } = await import("../grant-credentials.ts");
const { providers: [provider] } = JSON.parse(execFileSync(process.execPath,
  ["scripts/compile-providers.mjs", "providers/vercel-ai-gateway.provider.yaml"], { encoding: "utf8" }));
const id = "vercel-ai-gateway", model = "anthropic/claude-sonnet-4.6";
const usage = { input_tokens: 100, output_tokens: 20 };
const result = { id: "msg_fixture", type: "message", role: "assistant", model,
  content: [{ type: "text", text: "synthetic-answer" }], stop_reason: "end_turn", stop_sequence: null, usage };
const frame = value => `event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`;
const replay = [
  { role: "assistant", content: [{ type: "thinking", thinking: "synthetic-thinking", signature: "synthetic-signature" },
    { type: "redacted_thinking", data: "synthetic-redacted" }, { type: "tool_use", id: "tool_fixture", name: "lookup", input: {} }] },
  { role: "user", content: [{ type: "tool_result", tool_use_id: "tool_fixture", content: "synthetic-result" }] },
];

async function fixture(t, models = null) {
  const previous = snapshot.providers.find(p => p.id === id), row = structuredClone(provider);
  assert.ok(previous, "replace the bundled provider so the fixture exercises the new source");
  snapshot.providers.splice(snapshot.providers.indexOf(previous), 1, row);
  t.after(() => snapshot.providers.splice(snapshot.providers.indexOf(row), 1, previous));
  const values = new Map(), pending = [], events = [], sent = [];
  const env = { AI_GATEWAY_API_KEY: "synthetic-environment-fallback", ANTHROPIC_API_KEY: "synthetic-foreign-key", VERCEL_OIDC_TOKEN: "synthetic-oidc",
    POLICY_KV: { async get(k, type) {
      if (Array.isArray(k)) return new Map(k.map(k => [k, values.get(k) ?? null]));
      const value = values.get(k) ?? null;
      return value !== null && type === "stream" ? accessBytesResponse(JSON.stringify(value)).body : value;
    },
      async put(k, v) { values.set(k, JSON.parse(v)); }, async list() { return { keys: [], list_complete: true }; } },
    BUDGET_LEDGER: sqlBudgetNamespace(t), USAGE_QUEUE: { async send(e) { events.push(e); } } };
  env.ACCESS_CONTROL = continuationAuthority(t, env);
  attachGrantCredentialNamespace(env, { useExistingAuthority: true, kvValues: values });
  const policy = { enabled: true, generation: "fixture", providers: [id], models, tenantId: "fixture",
    monthlyBudgetMicros: 100, requestCostMicros: 7, budgetMode: "reserve", retainRequestContent: false };
  await authorityCall(env, "/policies/initialize-all", [{ policyId: "paid", policy },
    { policyId: "unpriced", policy: { ...policy, requestCostMicros: null } }, { policyId: "foreign", policy: { ...policy, providers: ["anthropic"] } }]);
  await authorityCall(env, "/credentials/initialize-all", await Promise.all(["paid", "unpriced", "foreign"].map(async id => ({ credentialId: id,
    credential: { enabled: true, secretSha256: await sha256Hex(`fixture-${id}`), policyId: id, policyGeneration: "fixture" } }))));
  await authorityCall(env, "/connections/initialize-all", [{ providerId: id, enabled: true }]);
  await putGrantCredentials(env, `oauth/paid/${id}`, { provider: id, kind: "api_key", enabled: true, credential: "synthetic-gateway-key" });
  const f = { env, events, sent, reply: () => Response.json(result),
    call(path, body, key = "paid") { return worker.fetch(new Request(`https://router.example${path}`, {
      method: body == null ? "GET" : "POST", headers: { authorization: `Bearer clawrouter-live-${key}-fixture-${key}`,
        "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "fixture-beta", "x-api-key": "synthetic-caller-key" },
      ...(body == null ? {} : { body: JSON.stringify(body) }),
    }), env, { waitUntil: p => pending.push(p) }); }, async drain() { while (pending.length) await Promise.all(pending.splice(0)); } };
  t.mock.method(globalThis, "fetch", async (url, init) => { const request = new Request(url, init); sent.push(request); return f.reply(request); });
  t.after(f.drain); return f;
}

test("Vercel gateway does not substitute native lab keys, OIDC or invented model prices", () => {
  assert.throws(() => configuredUpstream(provider, null, { ANTHROPIC_API_KEY: "synthetic-lab", VERCEL_OIDC_TOKEN: "synthetic-oidc" }), e => e.code === "provider_not_configured");
  assert.equal(provider.models.length, 1); assert.equal(provider.models[0].pricing, null);
  assert.equal(provider.models[0].nativeCapabilities, undefined);
});

for (const manifest of [false, true]) for (const stream of [false, true]) test(`Vercel ${manifest ? "manifest" : "native"} Messages ${stream ? "SSE" : "JSON"} preserves replay and settles one fixed charge`, async t => {
  const f = await fixture(t), body = { model, max_tokens: 256, stream, messages: replay,
    system: [{ type: "text", text: "synthetic-system", cache_control: { type: "ephemeral" } }],
    tools: [{ name: "lookup", input_schema: { type: "object", properties: {} } }] };
  const wire = frame({ type: "message_start", message: { ...result, content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 0 } } })
    + frame({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "synthetic-answer" } })
    + frame({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } }) + frame({ type: "message_stop" });
  let upstreamError;
  f.reply = async request => {
    try {
      assert.equal(request.url, "https://ai-gateway.vercel.sh/v1/messages");
      assert.equal(request.headers.get("authorization"), "Bearer synthetic-gateway-key");
      assert.equal(request.headers.get("x-api-key"), null);
      assert.equal(request.headers.get("anthropic-version"), "2023-06-01");
      assert.equal(request.headers.get("anthropic-beta"), "fixture-beta");
      assert.deepEqual(await request.json(), body);
      assert.equal(f.env.BUDGET_LEDGER.get("fixture:paid").reservations()[0].reserved_micros, 7);
      if (!stream) return Response.json(result);
      const bytes = new TextEncoder().encode(wire); let offset = 0;
      return new Response(new ReadableStream({ pull(c) { if (offset === bytes.length) c.close(); else { const end = Math.min(offset + 7, bytes.length); c.enqueue(bytes.slice(offset, end)); offset = end; } } }),
        { headers: { "content-type": "text/event-stream" } });
    } catch (e) { upstreamError = e; throw e; }
  };
  const r = await f.call(manifest ? `/v1/proxy/${id}/messages` : `/v1/native/${id}/v1/messages`, manifest ? { body: { ...body, model: `${id}/${model}` } } : body);
  assert.ifError(upstreamError); assert.equal(r.status, 200, await r.clone().text());
  if (stream) assert.equal(await r.text(), wire); else assert.deepEqual(await r.json(), result);
  await f.drain(); assert.equal(f.sent.length, 1);
  const rows = f.events.filter(e => e.type === "clawrouter.usage.v1"); assert.equal(rows.length, 1); assert.equal(rows[0].status, "success");
  assert.deepEqual([rows[0].input_tokens, rows[0].output_tokens, rows[0].total_tokens], [100, 20, 120]);
  assert.equal(rows[0].actual_cost_micros, 7); assert.doesNotMatch(JSON.stringify(rows), /synthetic-(?:thinking|signature|redacted|result|system|answer|gateway-key)/);
  const reservations = f.env.BUDGET_LEDGER.get("fixture:paid").reservations(); assert.equal(reservations.length, 1); assert.equal(reservations[0].settled, 1);
});

test("Vercel foreign policy and unknown price reject before egress", async t => {
  const f = await fixture(t), body = { model, max_tokens: 16, messages: [] };
  assert.equal((await f.call(`/v1/native/${id}/v1/messages`, body, "foreign")).status, 403);
  assert.equal((await f.call(`/v1/native/${id}/v1/messages`, body, "unpriced")).status, 400);
  assert.equal(f.sent.length, 0);
});

test("Vercel native SSE error retains error identity without fabricated usage", async t => {
  const f = await fixture(t);
  f.reply = () => new Response(frame({ type: "error", error: { type: "overloaded_error", message: "synthetic-upstream-error" } }), { headers: { "content-type": "text/event-stream" } });
  const r = await f.call(`/v1/native/${id}/v1/messages`, { model, max_tokens: 16, messages: [], stream: true });
  const body = await r.text(); await f.drain(); assert.match(body, /overloaded_error/);
  const [event] = f.events.filter(e => e.type === "clawrouter.usage.v1"); assert.equal(event.status, "provider_error"); assert.equal(event.total_tokens, null);
});

test("Vercel Messages disconnect cancels transport and leaves unknown usage", async t => {
  const f = await fixture(t); let cancelled = false;
  f.reply = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(frame({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "fixture" } }))); }, cancel() { cancelled = true; } }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
  const r = await f.call(`/v1/native/${id}/v1/messages`, { model, max_tokens: 16, messages: [], stream: true }); assert.equal(r.status, 200);
  const reader = r.body.getReader(); await reader.read(); await reader.cancel(); await f.drain(); assert.equal(cancelled, true);
  const [event] = f.events.filter(e => e.type === "clawrouter.usage.v1"); assert.equal(event.status, "client_error"); assert.equal(event.total_tokens, null);
});

for (const marked of [false, true]) for (const restricted of [false, true]) test(`Vercel ${marked ? "marked" : "data-only"} catalog preserves ${restricted ? "restricted" : "unrestricted"} native and manifest discovery`, async t => {
  const f = await fixture(t, restricted ? [`${id}/${model}`] : null);
  const visible = { id: model, object: "model", pricing: { input: "0.00001" }, reasoning_options: { type: "budget", min: 1024 } };
  const hidden = { id: "other/hidden", object: "model" };
  const envelope = data => marked ? { object: "list", data } : { data };
  f.reply = request => { assert.equal(request.url, "https://ai-gateway.vercel.sh/v1/models"); assert.equal(request.headers.get("authorization"), "Bearer synthetic-gateway-key");
    assert.equal(request.method, "GET"); assert.equal(request.headers.get("x-api-key"), null);
    return Response.json(envelope([visible, hidden])); };
  for (const manifest of [false, true]) {
    const r = await f.call(manifest ? `/v1/proxy/${id}/models_list` : `/v1/native/${id}/models`, manifest ? {} : undefined);
    assert.equal(r.status, 200, await r.clone().text());
    assert.deepEqual(await r.json(), envelope(restricted ? [visible] : [visible, hidden]));
    assert.match(r.headers.get("cache-control"), /private, no-store/);
  }
  await f.drain(); assert.equal(f.sent.length, 2);
  for (const reservation of f.env.BUDGET_LEDGER.get("fixture:paid").reservations()) assert.equal(reservation.reserved_micros, 0);
  const events = f.events.filter(e => e.type === "clawrouter.usage.v1"); assert.equal(events.length, 2);
  for (const event of events) { assert.equal(event.actual_cost_micros, 0); assert.equal(event.status, "success"); }
  assert.equal(provider.models[0].pricing, null);
});

for (const restricted of [false, true]) test(`Vercel ${restricted ? "restricted" : "unrestricted"} catalog still rejects malformed markers and rows`, async t => {
  const f = await fixture(t, restricted ? [`${id}/${model}`] : null);
  for (const body of [{ object: "wrong", data: [] }, { object: null, data: [] }, { data: {} }, { data: [{}] }, { data: [{ id: "" }] }]) {
    f.reply = () => Response.json(body);
    const r = await f.call(`/v1/native/${id}/models`);
    assert.equal(r.status, 502, await r.clone().text());
    assert.equal((await r.json()).error.code, "invalid_model_discovery_response");
  }
  await f.drain(); assert.equal(f.sent.length, 5);
  for (const event of f.events.filter(e => e.type === "clawrouter.usage.v1")) assert.equal(event.actual_cost_micros, 0);
});

test("Vercel empty data-only catalog does not revive its configured model", async t => {
  const f = await fixture(t);
  f.reply = () => Response.json({ data: [] });
  const r = await f.call(`/v1/native/${id}/models`);
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(await r.json(), { data: [] });
  await f.drain(); assert.equal(f.sent.length, 1);
});

test("Vercel catalog offers the SDK Messages path under the original selected policy", async t => {
  const f = await fixture(t, [`${id}/${model}`]);
  const r = await f.call("/v1/catalog"); assert.equal(r.status, 200, await r.clone().text());
  const catalog = await r.json(), visible = catalog.providers.find(p => p.id === id);
  const route = visible.routes.find(r => r.endpoint === "messages");
  assert.equal(route.path, "/v1/messages"); assert.equal(route.requestFormat, "anthropic.messages");
  assert.equal(route.responseFormat, "anthropic.messages"); assert.equal(route.streaming, "sse");
  assert.equal(visible.nativeBaseUrl, `/v1/native/${id}`);
  const offer = visible.offers.find(o => o.endpoint === "messages" && o.modelId === `${id}/${model}` && o.routeKind === "native");
  assert.ok(offer); assert.equal(offer.eligible, true); assert.equal(offer.policyId, "paid");
  assert.equal(offer.route, `/v1/native/${id}/v1/messages`); assert.equal(f.sent.length, 0);
  const body = { model, max_tokens: 16, messages: [{ role: "user", content: "synthetic-input" }] };
  const response = await f.call(visible.nativeBaseUrl + route.path, body);
  assert.equal(response.status, 200, await response.clone().text()); await response.text(); await f.drain();
  assert.equal(f.sent.length, 1); assert.equal(f.sent[0].url, "https://ai-gateway.vercel.sh/v1/messages");
  assert.equal(f.sent[0].headers.get("authorization"), "Bearer synthetic-gateway-key");
  assert.deepEqual(await f.sent[0].json(), body);
  assert.equal(provider.endpoints.find(e => e.id === "messages").upstreamPath, "/messages");
  assert.equal(visible.routes.find(r => r.endpoint === "chat_completions").path, "/chat/completions");
});

test("Vercel does not create an unversioned or doubled-version native Messages alias", async t => {
  const f = await fixture(t), body = { model, max_tokens: 16, messages: [] };
  for (const path of ["/messages", "/v1/v1/messages"]) {
    const r = await f.call(`/v1/native/${id}${path}`, body);
    assert.equal(r.status, 404, await r.clone().text()); await r.text();
  }
  await f.drain(); assert.equal(f.sent.length, 0);
});
