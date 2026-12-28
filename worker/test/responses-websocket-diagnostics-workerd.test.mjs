import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startWorkerdFixture } from "../../test/helpers/workerd.mjs";

const privateText = "DIAGNOSTIC_PRIVATE_SENTINEL";
const router = `
import handler from './worker/index.ts';
export * from './worker/index.ts';
const diagnostics = [], warn = console.warn;
console.warn = (value, ...rest) => {
  if (value?.event === 'responses_websocket_failure') diagnostics.push(value);
  else warn(value, ...rest);
};
export default {...handler, fetch(request, env, ctx) {
  if (new URL(request.url).pathname === '/fixture/diagnostics') return Response.json(diagnostics);
  return handler.fetch(request, env, ctx);
}};`;
const upstream = `
const attempts = [];
export default {fetch(request) {
  if (new URL(request.url).pathname === '/fixture/state') return Response.json(attempts);
  if (request.headers.get('upgrade') !== 'websocket') return new Response(null, {status:400});
  const pair = new WebSocketPair(); pair[1].accept();
  pair[1].addEventListener('message', ({data}) => {
    const frame = JSON.parse(data), scenario = frame.input;
    attempts.push(scenario);
    const send = value => pair[1].send(JSON.stringify(value));
    const error = {code:'server_error',message:'${privateText}'};
    if (scenario === 'error_before_start') { send({type:'error',status:500,error}); return; }
    if (scenario === 'error_rate_limit') { send({type:'error',status_code:429,error:{code:'rate_limit_exceeded',message:'${privateText}'},headers:{'retry-after':'12'}}); return; }
    if (scenario === 'invalid_json') { pair[1].send('{' + '${privateText}'); return; }
    const response = {id:'response_' + attempts.length,status:'in_progress'};
    send({type:'response.created',response});
    if (scenario === 'disconnect') { pair[1].close(1013,'${privateText}'); return; }
    if (scenario === 'changed_identity') { send({type:'response.created',response:{id:'different_response'}}); return; }
    if (scenario === 'error_after_start') { send({type:'error',status:500,response_id:response.id,error}); return; }
    const outcome = scenario === 'failed' ? 'failed' : scenario === 'incomplete' ? 'incomplete' : 'completed';
    send({type:'response.' + outcome,response:{...response,status:outcome,output:[],usage:{input_tokens:1,output_tokens:1},...(outcome === 'failed' ? {error} : {})}});
  });
  return new Response(null,{status:101,webSocket:pair[0]});
}};`;

test("real Worker WebSockets diagnose failures once while preserving dispatch, settlement and successful reuse", { timeout: 60_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-ws-diagnostic-"));
  const sockets = []; let mf;
  t.after(async () => {
    sockets.forEach(s => s.close());
    try { await mf?.dispose(); } finally { await rm(temporary, { recursive: true, force: true }); }
  });
  mf = await startWorkerdFixture(temporary, router, upstream);
  const secret = "diagnostics-fixture", key = "clawrouter-live-fixture-" + secret;
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  await kv.put("policies/fixture", JSON.stringify({ enabled: true, generation: "g1", providers: ["openai"], tenantId: "default", monthlyBudgetMicros: 100_000, requestCostMicros: 7, retainRequestContent: false }));
  await kv.put("credentials/fixture", JSON.stringify({ enabled: true, secretSha256: createHash("sha256").update(secret).digest("hex"), policyId: "fixture", policyGeneration: "g1" }));
  await kv.put("connections/openai", JSON.stringify({ providerId: "openai", enabled: true }));
  const dispatch = (path, headers = {}) => mf.dispatchFetch("https://router.example" + path, { headers: { authorization: "Bearer " + key, ...headers } });
  const diagnostics = async () => (await dispatch("/fixture/diagnostics")).json();
  const upstreamWorker = await mf.getWorker("upstream");
  const attempts = async () => (await upstreamWorker.fetch("https://fixture.example/fixture/state")).json();
  async function until(read, predicate) {
    const deadline = Date.now() + 5_000;
    while (true) { const value = await read(); if (predicate(value)) return value; assert.ok(Date.now() < deadline, "fixture observation deadline"); await new Promise(r => setTimeout(r, 5)); }
  }
  let calls = 0, spent = 0, failures = 0;
  for (const native of [false, true]) {
    const opened = await dispatch(native ? "/v1/native/openai/v1/responses" : "/v1/responses", { upgrade: "websocket" });
    assert.equal(opened.status, 101); const reusable = opened.webSocket; reusable.accept(); sockets.push(reusable);
    for (const scenario of ["completed", "incomplete", "failed", "error_before_start", "error_rate_limit", "error_after_start", "disconnect", "invalid_json", "changed_identity"]) {
      // Reuse one ordinary connection through terminals, then reconnect naturally
      // for cases whose existing protocol behavior closes the connection.
      let socket = reusable;
      if (["invalid_json", "changed_identity"].includes(scenario)) {
        const fresh = await dispatch(native ? "/v1/native/openai/v1/responses" : "/v1/responses", { upgrade: "websocket" });
        assert.equal(fresh.status, 101); socket = fresh.webSocket; socket.accept(); sockets.push(socket);
      }
      const messages = [], onMessage = ({data}) => messages.push(JSON.parse(data)); socket.addEventListener("message", onMessage);
      socket.send(JSON.stringify({ type: "response.create", model: native ? "gpt-6-astra" : "openai/gpt-6-astra", input: scenario, metadata: { private: privateText }, max_output_tokens: 4 }));
      calls++; const success = ["completed", "incomplete"].includes(scenario);
      if (!success) failures++;
      const usage = await until(async () => (await dispatch("/v1/usage")).json(), x => x.usage?.summary?.requestCount === calls);
      const receipt = usage.usage.events[0], rateLimited = scenario === "error_rate_limit";
      const rejected = scenario === "error_before_start" || rateLimited;
      spent += rejected ? 0 : 7;
      assert.equal(usage.budget.spentMicros, spent); assert.equal(receipt.actual_cost_micros, rejected ? 0 : 7);
      assert.equal(receipt.status, success ? "success" : "provider_error");
      assert.equal(receipt.status_code, success ? 200 : rateLimited ? 429 : scenario.startsWith("error_") ? 500 : 502);
      const logs = await diagnostics(); assert.equal(logs.length, failures);
      const current = logs.filter(e => e.request_id === receipt.request_id);
      assert.equal(current.length, success ? 0 : 1);
      if (!success) {
        const e = current[0]; assert.equal(e.event, "responses_websocket_failure");
        assert.match(e.connection_id, /^[a-f0-9-]{36}$/); assert.equal(e.sent, true);
        assert.equal(e.execution_started, !rejected && scenario !== "invalid_json");
        const expected = { failed: "failed", error_before_start: "error", error_rate_limit: "error", error_after_start: "error", disconnect: "upstream_disconnect", invalid_json: "upstream_protocol_error", changed_identity: "upstream_protocol_error" }[scenario];
        assert.equal(e.outcome, expected);
        assert.equal(e.protocol_reason, scenario === "invalid_json" ? "invalid_json" : scenario === "changed_identity" ? "response_id_changed" : null);
        assert.equal(e.upstream_close_code, scenario === "disconnect" ? 1013 : null);
        assert.equal(e.error_code, rateLimited ? "rate_limit_exceeded" : ["failed", "error_before_start", "error_after_start"].includes(scenario) ? "server_error" : null);
        if (rateLimited) {
          assert.equal(e.error_status, 429);
          assert.deepEqual(messages.at(-1), { type: "error", status_code: 429, error: { code: "rate_limit_exceeded", message: privateText }, headers: { "retry-after": "12" } });
        }
        assert.ok(JSON.stringify(e).length < 512);
      }
      assert.equal((await attempts()).length, calls, "one upstream dispatch per intended create; no replay/probe");
      assert.ok(!JSON.stringify(logs).includes(privateText)); assert.ok(!JSON.stringify(logs).includes(secret));
      if (!["disconnect", "invalid_json", "changed_identity"].includes(scenario)) {
        assert.equal(messages.at(-1).type, scenario.startsWith("error_") ? "error" : "response." + scenario);
        if (!success) assert.ok(JSON.stringify(messages.at(-1)).includes(privateText), "wire error message is still forwarded unchanged");
      }
      socket.removeEventListener("message", onMessage);
    }
  }
  assert.equal(calls, 18); assert.equal(failures, 14);
});
