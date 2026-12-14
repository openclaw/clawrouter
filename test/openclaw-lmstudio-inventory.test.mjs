import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runOpenClawConsumer } from "./helpers/openclaw-consumer.mjs";

const source = process.env.CLAWROUTER_OPENCLAW_CHECKOUT;
const sourceHead = "d8bb939408aa4d2be7df0161748edb52ebf3b1fb";
const ids = ["keyless", "keyed", "empty", "aliases", "malformed", "error"];
const row = { key: "Keep", type: "llm", max_context_length: 32768, variants: ["other-alias"], loaded_instances: [{ id: "other-instance" }] };

test("actual LM Studio client consumes native inventory through workerd and SQLite", { skip: !source, timeout: 300_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-lmstudio-client-"));
  const { startWorkerdFixture } = await import("./helpers/workerd.mjs");
  let mf;
  try {
    mf = await startWorkerdFixture(temporary, router, upstream, { directRouter: true, preventEviction: true,
      upstreamDurableObjects: { UPSTREAM: { className: "Upstream", useSQLite: true } } });
    const origin = (await mf.unsafeGetDirectURL("router")).origin;
    const initialized = await fetch(origin + "/__lmstudio/init", { method: "POST" });
    assert.equal(initialized.status, 200, await initialized.text());
    await runOpenClawConsumer(t, { source, sourceHead,
      fixture: new URL("./fixtures/openclaw-lmstudio-inventory-contract.test.ts", import.meta.url),
      testPath: "extensions/lmstudio/worker-native-inventory-contract.test.ts",
      env: { CLAWROUTER_CONTRACT_ORIGIN: origin } });
    const state = await (await fetch(origin + "/__lmstudio/state")).json();
    assert.equal(state.charged, 0);
    assert.equal(state.calls.length, ids.length);
    assert.deepEqual(state.calls.map(call => call.id).sort(), [...ids].sort());
    for (const call of state.calls) {
      assert.equal(call.url, "https://lmstudio.example/prefix/api/v1/models");
      assert.equal(call.method, "GET"); assert.equal(call.body, "");
      assert.equal(call.authorization, call.id === "keyless" ? null : "Bearer fixture-" + call.id);
    }
    for (let attempt = 0; attempt < 100; attempt++) {
      const events = (await (await fetch(origin + "/__lmstudio/state")).json()).events;
      if (events.length === ids.length) {
        assert.ok(events.every(event => event.capability === "models.list" && event.actual_cost_micros === 0 && event.cost_basis === "none"));
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail("native inventory usage did not settle");
  } finally { try { await mf?.dispose(); } finally { await rm(temporary, { recursive: true, force: true }); } }
});

const router = `
import worker from './worker/index.ts';
export * from './worker/index.ts';
import { authorityCall } from './worker/authority.ts';
import { putGrantCredentials } from './worker/grant-credentials.ts';
import { sha256Hex } from './worker/utils.ts';
import { bodyBudgetCharged } from './worker/body-budget.ts';
const ids = ${JSON.stringify(ids)}, events = [], pending = [];
export default { ...worker, async fetch(request, env, context) {
  env.LMSTUDIO_BASE_URL = 'https://lmstudio.example/prefix/v1';
  const path = new URL(request.url).pathname;
  if (path === '/__lmstudio/init') {
    await authorityCall(env, '/policies/initialize-all', ids.map(id => ({ policyId: id, policy: {
      enabled: true, generation: 'g1', providers: ['lmstudio'], models: id === 'aliases' ? ['lmstudio/other-alias','lmstudio/other-instance'] : ['lmstudio/Keep'],
      tenantId: 'fixture', retainRequestContent: false, requestCostMicros: 17
    }})));
    const secretSha256 = await sha256Hex('fixture-secret');
    await authorityCall(env, '/credentials/initialize-all', ids.map(id => ({ credentialId: id, credential: { enabled: true, secretSha256, policyId: id, policyGeneration: 'g1' }})));
    await authorityCall(env, '/connections/initialize-all', [{ providerId: 'lmstudio', enabled: true }]);
    for (const id of ids.filter(id => id !== 'keyless')) await putGrantCredentials(env, 'oauth/'+id+'/lmstudio', { provider: 'lmstudio', kind: 'api_key', enabled: true, credential: 'fixture-'+id });
    return Response.json({ ready: true });
  }
  if (path === '/__lmstudio/state') {
    while (pending.length) await Promise.all(pending.splice(0));
    return Response.json({ calls: await (await fetch('https://upstream/state')).json(), events, charged: bodyBudgetCharged() });
  }
  return worker.fetch(request, env, { waitUntil(promise) { pending.push(promise); context.waitUntil(promise); }, passThroughOnException() { context.passThroughOnException(); } });
}, async queue(batch) { events.push(...batch.messages.map(message => message.body)); batch.ackAll(); } };
`;

const upstream = `
export class Upstream { constructor(state) { this.storage = state.storage; }
 async fetch(request) {
  const calls = await this.storage.get('calls') ?? [];
  if (new URL(request.url).pathname === '/state') return Response.json(calls);
  const authorization = request.headers.get('authorization'), id = authorization?.replace('Bearer fixture-', '') ?? 'keyless';
  calls.push({ id, url: request.url, authorization, method: request.method, body: await request.text() }); await this.storage.put('calls', calls);
  const row = ${JSON.stringify(row)};
  return Response.json(id === 'malformed' ? { data: [row] } : { models: id === 'empty' ? [] : [row, { key: 'hidden', variants: ['Keep'] }] }, { status: id === 'error' ? 503 : 200 });
 }
}
export default { fetch(request, env) { return env.UPSTREAM.get(env.UPSTREAM.idFromName('fixture')).fetch(request); } };
`;
