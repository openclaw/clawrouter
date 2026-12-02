import assert from "node:assert/strict";
import test from "node:test";
import { fixture, grantKey } from "./managed-runtime-fixture.mjs";
const { snapshot } = await import("../provider-catalog.ts");
const { putGrantCredentials, revokeGrantCredentials } = await import("../grant-credentials.ts");
const { overrideHotCacheConfig } = await import("../hot-cache.ts");
const { bodyBudgetCharged, BodyLease } = await import("../body-budget.ts");
const id = "catalog-fixture", capacity = 32 * 1024 * 1024;
const catalog = { object: "list", data: [{ id: "allowed", object: "model" }, { id: "hidden", object: "model" }] };

async function setup(t) {
  const source = structuredClone(snapshot.providers.find(provider => provider.id === "openai"));
  const f = await fixture(t, { providerId: id, pooled: true, configure(provider) {
    Object.assign(provider, source, { id, native_prefixes: [id], base_urls: { default: "https://catalog.example/v1" },
      routing: { nativePrefixes: [id], modelPrefixes: [id + "/"], baseUrlParam: null, serviceParam: null },
      auth: { schemes: [{ type: "bearer", header: "Authorization", format: "Bearer ${secret}", secretKind: "api_key" }], grantTransports: {} },
      models: ["allowed", "hidden"].map(upstream => ({ id: id + "/" + upstream, upstream, capabilities: [], pricing: null, pricing_ref: null })),
      endpoints: source.endpoints.filter(endpoint => endpoint.id === "models_list"),
      capabilities: [{ id: "models.list", endpoint: "models_list", methods: ["GET"] }],
    });
    provider.adapter.injectHeaders = {}; provider.adapter.passthroughHeaders = [];
    provider.endpoints[0].path = "/models";
  } });
  f.env.CATALOG_FIXTURE_API_KEY = "synthetic-environment-key";
  f.policy.grantRouting = { eligibleGrants: { [id]: ["replicate"] }, environmentFallback: true, failover: true };
  await f.authority("/policies/put", { policyId: "fixture", policy: f.policy });
  f.upstream = () => Response.json(catalog);
  f.request = (manifest = false, init = {}) => f.call(manifest ? `/v1/proxy/${id}/models_list` : `/v1/native/${id}/models`, null, init);
  f.replace = extra => putGrantCredentials(f.env, grantKey, { provider: id, kind: "api_key", enabled: true, credential: "synthetic-original-key", ...extra });
  f.policyUpdate = async extra => { Object.assign(f.policy, extra); await f.authority("/policies/put", { policyId: "fixture", policy: f.policy }); };
  overrideHotCacheConfig({ admissionMaxAgeMs: 30000, credentialMaxAgeMs: 60000 });
  return f;
}
async function consume(f, response) { const body = await response.json(); await f.drain(); assert.equal(bodyBudgetCharged(), 0); return body; }

const lmstudioInventory = { models: [
  { key: " Keep ", type: "llm", max_context_length: 32768, variants: ["hidden-alias"], loaded_instances: [{ id: "hidden-instance" }] },
  { key: "hidden", variants: ["Keep"] },
] };
async function setupLmstudio(t, keyed, base = "https://catalog.example/prefix/v1") {
  const f = await fixture(t, { providerId: "lmstudio", compiledProvider: true, pooled: keyed, configure(provider) {
    provider.base_urls.default = base;
  } });
  f.policy.models = ["lmstudio/Keep"];
  await f.authority("/policies/put", { policyId: "fixture", policy: f.policy });
  f.upstream = () => Response.json(lmstudioInventory);
  f.request = (route = "native", extra = {}) => f.call(route === "native" ? "/v1/native/lmstudio/api/v1/models"
    : "/v1/proxy/lmstudio/models_native", route === "post" ? {} : null, extra);
  return f;
}

for (const keyed of [false, true]) {
  for (const route of ["native", "manifest", "post"]) test(`LM Studio ${keyed ? "keyed" : "keyless"} ${route} native inventory keeps canonical scope`, async t => {
    const f = await setupLmstudio(t, keyed);
    const response = await f.request(route);
    assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(await consume(f, response), { models: [{ ...lmstudioInventory.models[0], key: "Keep" }] });
    assert.equal(f.sent.length, 1);
    assert.equal(f.sent[0].url, "https://catalog.example/prefix/api/v1/models");
    assert.equal(f.sent[0].method, "GET"); assert.equal(f.sent[0].body, null);
    assert.equal(f.sent[0].headers.get("authorization"), keyed ? "Bearer synthetic-original-key" : null);
    assert.ok((await f.events()).every(event => event.actual_cost_micros === 0 && event.cost_basis === "none"));
  });

  for (const mutation of ["destination", "endpoint", "format", "query", "policy", "credential"]) test(`LM Studio ${keyed ? "keyed" : "keyless"} rejects ${mutation} during original read`, async t => {
    const f = await setupLmstudio(t, keyed);
    f.upstream = () => new Response(new ReadableStream({ async pull(controller) {
      const endpoint = f.provider.endpoints.find(endpoint => endpoint.id === "models_native");
      if (mutation === "destination") f.provider.base_urls.default = "https://other.example/v1";
      if (mutation === "endpoint") endpoint.id = "other";
      if (mutation === "format") endpoint.response_format = "openai.models";
      if (mutation === "query") endpoint.query.extra = "1";
      if (mutation === "policy") await f.authority("/policies/put", { policyId: "fixture", policy: { ...f.policy, enabled: false } });
      if (mutation === "credential") {
        if (keyed) await revokeGrantCredentials(f.env, grantKey);
        else await putGrantCredentials(f.env, "oauth/fixture/lmstudio", { provider: "lmstudio", kind: "api_key", enabled: true, credential: "replacement" });
      }
      controller.enqueue(new TextEncoder().encode(JSON.stringify(lmstudioInventory))); controller.close();
    } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
    const response = await f.request(); assert.ok(response.status >= 400);
    assert.doesNotMatch(JSON.stringify(await consume(f, response)), /hidden-instance|hidden-alias|"Keep"/);
    assert.equal(f.sent.length, 1);
  });

  for (const body of [{ data: [] }, { models: [{ key: "hidden" }, { key: " hidden " }] }, { models: [null] }])
    test(`LM Studio ${keyed ? "keyed" : "keyless"} rejects malformed hidden inventory ${JSON.stringify(body)}`, async t => {
      const f = await setupLmstudio(t, keyed); f.upstream = () => Response.json(body);
      const response = await f.request(); assert.equal(response.status, 502); await consume(f, response);
    });

  test(`LM Studio ${keyed ? "keyed" : "keyless"} aliases and instances confer no visibility`, async t => {
    const f = await setupLmstudio(t, keyed);
    await f.authority("/policies/put", { policyId: "fixture", policy: { ...f.policy, models: ["lmstudio/hidden-alias", "lmstudio/hidden-instance"] } });
    const response = await f.request(); assert.equal(response.status, 200);
    assert.deepEqual(await consume(f, response), { models: [] });
  });

  for (const status of [201, 401, 503]) test(`LM Studio ${keyed ? "keyed" : "keyless"} rejects upstream status ${status}`, async t => {
    const f = await setupLmstudio(t, keyed); f.upstream = () => Response.json({ models: [{ key: "private-error" }] }, { status });
    const response = await f.request(); assert.equal(response.status, status >= 400 ? status : 502);
    assert.doesNotMatch(JSON.stringify(await consume(f, response)), /private-error/);
  });

  test(`LM Studio ${keyed ? "keyed" : "keyless"} caller abort joins original reader cancellation`, async t => {
    const f = await setupLmstudio(t, keyed), caller = new AbortController();
    const reading = Promise.withResolvers(), cleanup = Promise.withResolvers(), canceling = Promise.withResolvers();
    let physical, canceled = 0;
    f.upstream = () => new Response(physical = new ReadableStream({ pull() { reading.resolve(); }, async cancel() {
      canceled++; canceling.resolve(); await cleanup.promise;
    } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
    const pending = f.request("native", { signal: caller.signal });
    try {
      await waitForCheckpoint(t, reading.promise, pending); caller.abort(); await waitForCheckpoint(t, canceling.promise, pending);
      assert.equal(bodyBudgetCharged(), capacity);
      cleanup.resolve(); const response = await pending; assert.ok(response.status >= 400); await response.text(); await f.drain();
      assert.equal(canceled, 1); assert.equal(physical.locked, false); assert.equal(bodyBudgetCharged(), 0);
    } finally { caller.abort(); cleanup.resolve(); await pending; await f.drain(); }
  });
}

for (const manifest of [false, true]) {
  test(`generic ${manifest ? "manifest" : "native"} catalog pins original key, destination, bodyless request and unknown facts`, async t => {
    const f = await setup(t);
    f.upstream = request => {
      assert.equal(bodyBudgetCharged(), capacity); assert.equal(request.url, "https://catalog.example/v1/models");
      assert.equal(request.method, "GET"); assert.equal(request.body, null); assert.equal(request.redirect, "manual");
      assert.equal(request.headers.get("authorization"), "Bearer synthetic-original-key"); assert.equal(request.headers.has("x-api-key"), false);
      assert.ok(request.signal instanceof AbortSignal); return Response.json(catalog);
    };
    const response = await f.request(manifest, { headers: { "x-api-key": "synthetic-caller-key" } });
    assert.equal(response.status, 200, await response.clone().text()); assert.deepEqual(await consume(f, response), catalog);
    assert.equal(f.sent.length, 1); const events = await f.events(); assert.equal(events.length, 1);
    assert.equal(events[0].actual_cost_micros, 0); assert.equal(events[0].cost_basis, "none"); assert.equal(events[0].grant_key, grantKey);
  });

  for (const change of ["revoke", "rotate", "policy", "caller", "routing", "destination"]) test(`generic ${manifest ? "manifest" : "native"} warm catalog ${change} during final owner wait denies before fetch`, async t => {
    const f = await setup(t); await consume(f, await f.request(manifest));
    const policyChange = ["policy", "caller", "routing"].includes(change);
    const binding = policyChange ? "ACCESS_CONTROL" : "GRANT_CREDENTIALS", namespace = f.env[binding]; let armed = true, checked = false;
    f.env[binding] = { ...namespace, get(name) { const owner = namespace.get(name); return { async fetch(url, init) {
      if (new URL(url).pathname === (policyChange ? "/authorization/snapshot" : "/inspect") && armed) {
        armed = false; checked = true;
        if (change === "revoke") await revokeGrantCredentials(f.env, grantKey);
        if (change === "rotate") await f.replace({ credential: "synthetic-new-key" });
        if (change === "policy") await f.policyUpdate({ enabled: false });
        if (change === "caller") await f.authority("/credentials/mutate", { credentialId: "fixture", operation: "revoke", scope: "admin", actor: { auth: "admin_token", role: "admin", email: "fixture@example.com" } });
        if (change === "routing") await f.policyUpdate({ grantRouting: { eligibleGrants: { [id]: [] }, environmentFallback: true, failover: true } });
        if (change === "destination") f.provider.base_urls.default = "https://other.example/v1";
      }
      return owner.fetch(url, init);
    } }; } };
    const response = await f.request(manifest);
    assert.ok(response.status >= 400, await response.clone().text()); await consume(f, response);
    assert.equal(checked, true); assert.equal(f.sent.length, 1); assert.ok((await f.events()).every(event => event.actual_cost_micros === 0));
  });

  for (const change of ["revoke", "rotate", "policy", "caller", "routing"]) test(`generic ${manifest ? "manifest" : "native"} ${change} while reading metadata prevents publication`, async t => {
    const f = await setup(t); await consume(f, await f.request(manifest)); let consumed = false;
    f.upstream = () => new Response(new ReadableStream({ async pull(controller) {
      assert.equal(bodyBudgetCharged(), capacity); consumed = true;
      if (change === "revoke") await revokeGrantCredentials(f.env, grantKey);
      if (change === "rotate") await f.replace({ credential: "synthetic-new-key" });
      if (change === "policy") await f.policyUpdate({ enabled: false });
      if (change === "caller") await f.authority("/credentials/mutate", { credentialId: "fixture", operation: "revoke", scope: "admin", actor: { auth: "admin_token", role: "admin", email: "fixture@example.com" } });
      if (change === "routing") await f.policyUpdate({ grantRouting: { eligibleGrants: { [id]: [] }, environmentFallback: true } });
      controller.enqueue(new TextEncoder().encode(JSON.stringify(catalog))); controller.close();
    } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
    const response = await f.request(manifest); assert.ok(response.status >= 400); assert.equal(consumed, true);
    const result = await consume(f, response); assert.doesNotMatch(JSON.stringify(result), /"hidden"|synthetic-original-key/); assert.equal(f.sent.length, 2);
  });

  for (const models of [[`${id}/allowed`], []]) test(`generic ${manifest ? "manifest" : "native"} final policy intersects complete metadata (${models.length})`, async t => {
    const f = await setup(t); await consume(f, await f.request(manifest));
    f.upstream = async () => { await f.policyUpdate({ models }); return Response.json(catalog); };
    const response = await f.request(manifest); assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(await consume(f, response), { object: "list", data: models.length ? [catalog.data[0]] : [] });
  });
}

test("catalog policy broadening cannot widen the originally admitted inventory", async t => {
  const f = await setup(t); await f.policyUpdate({ models: [`${id}/allowed`] });
  f.upstream = async () => { await f.policyUpdate({ models: null }); return Response.json(catalog); };
  assert.deepEqual(await consume(f, await f.request()), { object: "list", data: [catalog.data[0]] });
});

test("catalog rejects caller pagination, bodies, credential and destination overrides before fetch", async t => {
  const f = await setup(t);
  for (const suffix of ["?limit=1", "?page=1", "?after_id=allowed", "?url=https://other.example", "?api_key=synthetic-caller-key"]) {
    const response = await f.call(`/v1/proxy/${id}/models_list${suffix}`, null); assert.equal(response.status, 400); await consume(f, response);
  }
  const response = await f.call(`/v1/proxy/${id}/models_list`, { body: { model: "allowed" } }); assert.equal(response.status, 400); await consume(f, response);
  f.provider.adapter.injectHeaders.Authorization = "Bearer synthetic-static-key";
  assert.equal((await f.request()).status, 503); assert.equal(f.sent.length, 0); await f.drain();
});

test("catalog missing original owner never borrows an available environment key", async t => {
  const f = await setup(t); await revokeGrantCredentials(f.env, grantKey);
  const response = await f.request(); assert.equal(response.status, 503); await consume(f, response); assert.equal(f.sent.length, 0);
});

test("catalog capacity refuses before physical fetch and releases at complete producer EOF", async t => {
  const f = await setup(t), held = new BodyLease(); assert.ok(held.grow(40 * 1024 * 1024));
  try { const response = await f.request(); assert.equal(response.status, 503); await response.text(); assert.equal(f.sent.length, 0); }
  finally { held.release(); }
  await consume(f, await f.request()); assert.equal(f.sent.length, 1);
});

for (const failure of ["abort", "timeout", "overflow"]) test(`catalog ${failure} cancels the original physical reader and releases capacity`, { timeout: 5000 }, async t => {
  const f = await setup(t); if (failure === "timeout") f.provider.endpoints[0].timeout_ms = 20;
  const controller = new AbortController(); let cancel = false, pulled; const reached = new Promise(resolve => { pulled = resolve; });
  f.upstream = () => new Response(new ReadableStream({ pull(stream) { assert.equal(bodyBudgetCharged(), capacity); pulled(); if (failure === "overflow") stream.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); }, cancel() { cancel = true; } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
  const pending = f.request(false, { signal: controller.signal }); await reached; if (failure === "abort") controller.abort();
  const response = await pending; assert.ok(response.status >= 400); await consume(f, response);
  assert.equal(cancel, true); assert.equal(f.sent.length, 1); assert.equal((await f.events())[0].actual_cost_micros, 0);
});


test("catalog bounds even empty chunks before retaining unbounded metadata objects", async t => {
  const f = await setup(t); let reads = 0, canceled = false;
  f.upstream = () => new Response(new ReadableStream({ pull(controller) { reads++; controller.enqueue(new Uint8Array()); }, cancel() { canceled = true; } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
  const response = await f.request(); assert.equal(response.status, 502); await consume(f, response);
  assert.equal(reads, 8192); assert.equal(canceled, true); assert.equal(f.sent.length, 1);
});


for (const changed of [false, true]) test(`catalog fixed server query remains bound through metadata parsing (${changed})`, async t => {
  const f = await setup(t); f.provider.endpoints[0].query = { filter: "with_meta", sort_by: "configured" };
  f.upstream = request => {
    assert.equal(request.url, "https://catalog.example/v1/models?filter=with_meta&sort_by=configured");
    if (changed) f.provider.endpoints[0].query.filter = "different";
    return Response.json(catalog);
  };
  const response = await f.request(); assert.equal(response.status, changed ? 503 : 200); const result = await consume(f, response);
  if (!changed) assert.deepEqual(result, catalog);
  assert.equal(f.sent.length, 1);
});

for (const changed of [false, true]) test(`native catalog error delivery requires current original authority (${changed})`, async t => {
  const f = await setup(t), error = { error: { message: "synthetic native refusal" } };
  f.upstream = async () => { if (changed) await revokeGrantCredentials(f.env, grantKey); return Response.json(error, { status: 429, headers: { "retry-after": "60" } }); };
  const response = await f.request(); assert.equal(response.status, changed ? 503 : 429); const result = await consume(f, response);
  if (!changed) { assert.deepEqual(result, error); assert.equal(response.headers.get("retry-after"), "60"); }
  else assert.doesNotMatch(JSON.stringify(result), /synthetic native refusal/);
  assert.equal(f.sent.length, 1); assert.equal((await f.events())[0].actual_cost_micros, 0);
});
const retirementGate = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
for (const first of ["read", "cancel"]) for (const cleanupRejects of [false, true]) {
  test("generic catalog public abort holds physical read, first cancel and capacity (" + first + ", rejection=" + cleanupRejects + ")", { timeout: 5000 }, async t => {
    const f = await setup(t), caller = new AbortController();
    const started = retirementGate(), cancelStarted = retirementGate(), readAck = retirementGate(), cancelAck = retirementGate();
    let physical, reads = 0, cancels = 0, unlocks = 0, drained = false;
    f.upstream = () => {
      physical = new ReadableStream({ pull() { started.resolve(); }, async cancel() {
        cancels++; cancelStarted.resolve(); await cancelAck.promise;
        if (cleanupRejects) throw new Error("synthetic cleanup rejection");
      } }, { highWaterMark: 0 });
      const acquire = physical.getReader.bind(physical);
      physical.getReader = () => {
        const reader = acquire();
        return { async read() { reads++; try { return await reader.read(); } finally { await readAck.promise; } },
          cancel: reason => reader.cancel(reason), releaseLock() { unlocks++; reader.releaseLock(); } };
      };
      return new Response(physical, { headers: { "content-type": "application/json" } });
    };
    try {
      const pending = f.request(false, { signal: caller.signal }); await started.promise; caller.abort(new Error("synthetic caller stop"));
      const response = await pending; assert.equal(response.status, 502); await response.text(); await cancelStarted.promise;
      const retirement = f.drain().then(() => { drained = true; });
      assert.equal(physical.locked, true); assert.equal(bodyBudgetCharged(), capacity); assert.equal(cancels, 1);
      const contender = new BodyLease(); assert.equal(contender.grow(33 * 1024 * 1024), false); contender.release();
      (first === "read" ? readAck : cancelAck).resolve();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(drained, false); assert.equal(physical.locked, true); assert.equal(bodyBudgetCharged(), capacity);
      (first === "read" ? cancelAck : readAck).resolve(); await retirement;
      assert.equal(reads, 1); assert.equal(cancels, 1); assert.equal(unlocks, 1); assert.equal(physical.locked, false);
      assert.equal(bodyBudgetCharged(), 0); assert.equal(f.sent.length, 1);
      const events = await f.events(); assert.equal(events.length, 1); assert.equal(events[0].actual_cost_micros, 0);
    } finally { readAck.resolve(); cancelAck.resolve(); }
  });
}

for (const cleanupRejects of [false, true]) test("generic catalog aborted physical fetch retains its late body through first cleanup (" + cleanupRejects + ")", { timeout: 5000 }, async t => {
  const f = await setup(t), caller = new AbortController(), fetched = retirementGate(), responseGate = retirementGate();
  const cancelStarted = retirementGate(), cleanup = retirementGate(); let physical, cancels = 0, drained = false;
  f.upstream = request => {

    fetched.resolve(); return responseGate.promise;
  };
  try {
    const pending = f.request(false, { signal: caller.signal }); await fetched.promise; caller.abort();
    const response = await pending; assert.equal(response.status, 502); await response.text();
    const retirement = f.drain().then(() => { drained = true; });
    assert.equal(bodyBudgetCharged(), capacity); assert.equal(drained, false);
    physical = new ReadableStream({ async cancel() { cancels++; cancelStarted.resolve(); await cleanup.promise;
      if (cleanupRejects) throw new Error("synthetic late cleanup rejection");
    } }, { highWaterMark: 0 });
    responseGate.resolve(new Response(physical, { headers: { "content-type": "application/json" } }));
    await cancelStarted.promise;
    assert.equal(physical.locked, true); assert.equal(bodyBudgetCharged(), capacity); assert.equal(drained, false);
    cleanup.resolve(); await retirement;
    assert.equal(cancels, 1); assert.equal(physical.locked, false); assert.equal(bodyBudgetCharged(), 0);
    assert.equal(f.sent.length, 1); assert.equal((await f.events()).length, 1);
  } finally { responseGate.resolve(new Response(null)); cleanup.resolve(); }
});

test("keyless catalog compatibility admits only fixed local metadata declarations", async () => {
  const { grantSupports } = await import("../grant-compatibility.ts");
  for (const id of ["llama-cpp", "lmstudio", "omlx", "sglang", "vllm"]) {
    const provider = structuredClone(snapshot.providers.find(provider => provider.id === id));
    const endpoint = provider.endpoints.find(endpoint => endpoint.id === "models_list");
    const requirement = { provider, endpoint, mode: "http", model: null };
    assert.equal(grantSupports(requirement, null), true, id);
    assert.equal(grantSupports(requirement, { kind: "oauth" }), false, id);
    for (const changed of [
      { mode: "websocket" }, { model: "inference-model" },
      { provider: { ...provider, id: "openai" } },
      { provider: { ...provider, auth: { ...provider.auth, schemes: [{ ...provider.auth.schemes[0], required: true }] } } },
      ...[{ id: "other" }, { path: "/other" }, { method: "POST", methods: ["POST"] },
        { methods: ["GET", "POST"] }, { request_format: "anthropic.models" }, { response_format: "anthropic.models" }]
        .map(change => ({ endpoint: { ...endpoint, ...change } })),
    ]) assert.equal(grantSupports({ ...requirement, ...changed }, null), false, id);
  }
});

async function setupKeyless(t) {
  const f = await fixture(t, { providerId: "omlx", compiledProvider: true, configure(provider) {
    provider.base_urls.default = "https://catalog.example/v1";
  } });
  f.upstream = () => Response.json(catalog);
  f.request = (manifest = false, init = {}) => f.call(manifest ? "/v1/proxy/omlx/models_list" : "/v1/native/omlx/models", null, init);
  f.policyUpdate = async extra => { Object.assign(f.policy, extra); await f.authority("/policies/put", { policyId: "fixture", policy: f.policy }); };
  return f;
}

for (const manifest of [false, true]) {
  for (const change of ["caller", "policy", "connection", "missing", "unavailable", "route", "destination", "auth", "header", "grant", "restricted", "shared", "stale"]) {
    test(`keyless ${manifest ? "manifest" : "native"} ${change} during original metadata read withholds rows`, async t => {
      const f = await setupKeyless(t); let read = false;
      f.upstream = () => new Response(new ReadableStream({ async pull(controller) {
        read = true;
        if (change === "caller") await f.authority("/credentials/mutate", { credentialId: "fixture", operation: "revoke", scope: "admin", actor: { auth: "admin_token", role: "admin", email: "fixture@example.com" } });
        if (change === "policy") await f.policyUpdate({ enabled: false });
        if (change === "connection") await f.authority("/connections/put", { providerId: "omlx", enabled: false });
        if (change === "missing") f.env.ACCESS_CONTROL.objects.get("policy-bindings").db.prepare("DELETE FROM provider_connections WHERE provider_id = ?").run("omlx");
        if (change === "unavailable") {
          const namespace = f.env.ACCESS_CONTROL;
          f.env.ACCESS_CONTROL = { ...namespace, get(name) { const owner = namespace.get(name); return { fetch(url, init) {
            return new URL(url).pathname === "/connections/resolve" ? new Response("unavailable", { status: 503 }) : owner.fetch(url, init);
          } }; } };
        }
        if (change === "route") f.provider.endpoints.find(endpoint => endpoint.id === "models_list").path = "/other";
        if (change === "destination") f.provider.base_urls.default = "https://other.example/v1";
        if (change === "auth") f.env.OMLX_API_KEY = "synthetic-new-key";
        if (change === "header") f.provider.adapter.injectHeaders.Authorization = "Bearer synthetic-new-key";
        if (change === "grant") await putGrantCredentials(f.env, "oauth/fixture/omlx", { provider: "omlx", kind: "api_key", enabled: true, credential: "synthetic-new-key" });
        if (["restricted", "shared", "stale"].includes(change)) await f.policyUpdate({ grantRouting: {
          environmentFallback: true,
          ...(change === "restricted" ? { eligibleGrants: { omlx: [] } } : change === "shared" ? { sharedGrants: { omlx: ["oauth/other/shared-owner"] } } : { staleState: "deny" }),
        } });
        controller.enqueue(new TextEncoder().encode(JSON.stringify(catalog))); controller.close();
      } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
      const response = await f.request(manifest); assert.ok(response.status >= 400); assert.equal(read, true);
      assert.doesNotMatch(JSON.stringify(await consume(f, response)), /"allowed"|"hidden"|synthetic-new-key/);
      assert.equal(f.sent.length, 1); assert.ok((await f.events()).every(event => event.actual_cost_micros === 0));
    });
  }
  for (const [original, current, expected] of [[null, ["omlx/allowed"], [catalog.data[0]]], [["omlx/allowed"], null, [catalog.data[0]]], [["omlx/allowed"], [], []]]) {
    test(`keyless ${manifest ? "manifest" : "native"} scope intersection ${JSON.stringify([original, current])}`, async t => {
      const f = await setupKeyless(t); await f.policyUpdate({ models: original });
      f.upstream = async () => { await f.policyUpdate({ models: current }); return Response.json(catalog); };
      const response = await f.request(manifest); assert.equal(response.status, 200, await response.clone().text());
      assert.deepEqual(await consume(f, response), { object: "list", data: expected }); assert.equal(f.sent.length, 1);
    });
  }
}

for (const change of ["key", "restricted", "shared", "stale", "query"]) test(`keyless original ${change} is not an admitted owner`, async t => {
  const f = await setupKeyless(t);
  if (change === "key") f.env.OMLX_API_KEY = "synthetic-environment-key";
  if (["restricted", "shared", "stale"].includes(change)) await f.policyUpdate({ grantRouting: { environmentFallback: true,
    ...(change === "restricted" ? { eligibleGrants: { omlx: [] } } : change === "shared" ? { sharedGrants: { omlx: ["oauth/other/shared-owner"] } } : { staleState: "deny" }) } });
  const response = change === "query" ? await f.call("/v1/native/omlx/models?base_url=https://other.example", null) : await f.request();
  assert.ok(response.status >= 400); await consume(f, response); assert.equal(f.sent.length, 0);
});

async function waitForCheckpoint(t, checkpoint, pending) {
  let stopped;
  const cancelled = new Promise((_, reject) => {
    stopped = () => reject(t.signal.reason);
    if (t.signal.aborted) stopped();
    else t.signal.addEventListener("abort", stopped, { once: true });
  });
  try {
    await Promise.race([checkpoint, cancelled, pending.then(response => {
      assert.fail(`request returned HTTP ${response.status} before the expected checkpoint`);
    })]);
  } finally { t.signal.removeEventListener("abort", stopped); }
}

for (const fault of ["malformed", "overflow", "abort"]) test(`keyless ${fault} preserves the original reader and zero charge`, { timeout: 5000 }, async t => {
  const f = await setupKeyless(t), abort = new AbortController(); let canceled = false, reached;
  const reading = new Promise(resolve => { reached = resolve; });
  f.upstream = () => new Response(new ReadableStream({ pull(controller) {
    reached();
    if (fault === "malformed") { controller.enqueue(new TextEncoder().encode("{")); controller.close(); }
    if (fault === "overflow") controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1));
  }, cancel() { canceled = true; } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
  const stop = () => abort.abort();
  t.signal.addEventListener("abort", stop, { once: true });
  const pending = f.request(false, { signal: abort.signal });
  try {
    await waitForCheckpoint(t, reading, pending); if (fault === "abort") abort.abort();
    const response = await pending; assert.ok(response.status >= 400); await consume(f, response);
    if (fault !== "malformed") assert.equal(canceled, true);
    assert.equal(f.sent.length, 1); assert.ok((await f.events()).every(event => event.actual_cost_micros === 0));
  } finally {
    stop(); t.signal.removeEventListener("abort", stop);
    await pending.catch(() => {}); await f.drain();
  }
});

for (const fault of ["abort", "expiry"]) test(`keyless ${fault} after the joined connection read prevents row publication`, async t => {
  const f = await setupKeyless(t), abort = new AbortController();
  // Seed a real verified caller expiry before admission; do not forge an auth object.
  f.credential.expiresAt = new Date(Date.now() + 1000).toISOString();
  f.env.ACCESS_CONTROL.objects.get("policy-bindings").db.prepare("UPDATE proxy_credentials SET credential_json = ? WHERE credential_id = ?").run(JSON.stringify(f.credential), "fixture");
  const namespace = f.env.ACCESS_CONTROL; let reads = 0, completed = false;
  f.env.ACCESS_CONTROL = { ...namespace, get(name) { const owner = namespace.get(name); return { async fetch(url, init) {
    const response = await owner.fetch(url, init);
    if (new URL(url).pathname === "/connections/resolve" && ++reads === 2) {
      completed = true; if (fault === "abort") abort.abort(); else f.advance(1001);
    }
    return response;
  } }; } };
  const response = await f.request(false, { signal: abort.signal }); assert.ok(response.status >= 400);
  await consume(f, response); assert.equal(completed, true); assert.equal(f.sent.length, 1);
});


test("keyless null upstream without an original no-grant admission is rejected", async t => {
  const f = await setupKeyless(t);
  const { authenticateProxyKey, proxyAdmission } = await import("../proxy-auth.ts");
  const { configuredUpstream } = await import("../providers.ts");
  const { prepareModelDiscoveryOwner } = await import("../model-discovery-owner.ts");
  const request = new Request("https://router.example/v1/native/omlx/models", { headers: { authorization: "Bearer clawrouter-live-fixture-fixture-secret" } });
  const auth = await authenticateProxyKey(request.headers, f.env, [{ id: "omlx", tokenRef: "omlx" }]);
  assert.ok(!(auth instanceof Response)); assert.equal(proxyAdmission(auth).selection, undefined);
  const endpoint = f.provider.endpoints.find(endpoint => endpoint.id === "models_list");
  const selection = { provider: f.provider, endpoint, capability: "models.list", model: null, method: "GET", body: {}, pathParams: {} };
  const upstream = configuredUpstream(f.provider, null, f.env);
  await assert.rejects(prepareModelDiscoveryOwner(request, f.env, auth, selection, upstream, new URL("https://catalog.example/v1/models"), new Headers()), { code: "model_discovery_owner_unavailable" });
  assert.equal(f.sent.length, 0);
});

for (const path of ["/grant-pools/resolve", "/connections/resolve"]) for (const lateReject of [false, true]) {
  test(`keyless abort joins blocked post-EOF ${path} (${lateReject ? "rejected" : "fulfilled"}) before releasing capacity`, { timeout: 5000 }, async t => {
    const f = await setupKeyless(t), abort = new AbortController(), namespace = f.env.ACCESS_CONTROL;
    let entered, release, reads = 0, refreshSettled = false, retired = false, source;
    const reached = new Promise(resolve => { entered = resolve; });
    const held = new Promise(resolve => { release = resolve; });
    f.upstream = () => { source = Response.json(catalog); return source; };
    f.env.ACCESS_CONTROL = { ...namespace, get(name) { const owner = namespace.get(name); return { async fetch(url, init) {
      if (new URL(url).pathname !== path || ++reads !== 2) return owner.fetch(url, init);
      entered();
      try { await held; if (lateReject) throw undefined; return await owner.fetch(url, init); }
      finally { refreshSettled = true; }
    } }; } };
    const stop = () => { release(); abort.abort(new Error("synthetic caller stop")); };
    t.signal.addEventListener("abort", stop, { once: true });
    const pending = f.request(false, { signal: abort.signal });
    try {
      await waitForCheckpoint(t, reached, pending);
      // Metadata reached EOF and released its original lock; the remaining owner
      // is the original refresh, not another upstream request or response read.
      assert.equal(source.bodyUsed, true); assert.equal(source.body.locked, false);
      assert.equal(bodyBudgetCharged(), capacity);
      abort.abort(new Error("synthetic caller stop"));
      const response = await pending; assert.ok(response.status >= 400);
      assert.doesNotMatch(await response.text(), /"allowed"|"hidden"/);
      const retirement = f.drain().then(() => { retired = true; });
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(refreshSettled, false); assert.equal(retired, false);
      assert.equal(bodyBudgetCharged(), capacity); assert.equal(f.sent.length, 1);
      release(); await retirement;
    } finally {
      stop(); t.signal.removeEventListener("abort", stop);
      await pending.catch(() => {}); await f.drain();
    }
    assert.equal(refreshSettled, true); assert.equal(retired, true); assert.equal(bodyBudgetCharged(), 0);
    assert.equal(f.sent.length, 1); assert.ok((await f.events()).every(event => event.actual_cost_micros === 0));
  });
}
