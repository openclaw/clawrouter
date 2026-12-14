import consumerRows from "../scripts/openclaw-consumers.json" with { type: "json" };
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { createWorkerOutcomeFixture } from "./helpers/worker-outcome-fixture.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { parse } from "yaml";
import snapshot from "../worker/generated/provider-snapshot.json" with { type: "json" };
import { ownedLifetime, streamAndRetireSource, testOwnedLifetime } from "./helpers/openclaw-owned-lifetime.mjs";
import { runOpenClawConsumer } from "./helpers/openclaw-consumer.mjs";
import { startBundledWorkerdFixture } from "./helpers/workerd.mjs";

const source = process.env.CLAWROUTER_OPENCLAW_CHECKOUT;
const sourceHead = "d8bb939408aa4d2be7df0161748edb52ebf3b1fb";
const phase = "mythos5", models = ["claude-mythos-5"];
const cases = [
  ...["stream", "simple", "low", "medium", "high", "xhigh", "max", "minimal", "global", "us", "missing_geo", "image", "seed", "replay", "cross", "error", "refusal", "cancel"].map(id => ({ id, model: models[0], max: 128 })),
  ...["invalid", "foreign", "budget", "model_denied", "fast", "priority", "bad_geo", "revoked"].map(id => ({ id, model: models[0], max: 128, denied: true })),
  { id: "count", model: models[0], max: 0, count: true },
];
const charged = cases.filter(row => !row.denied), ownerId = id => "mythos_" + id;
const token = id => id === "invalid" ? "clawrouter-live-mythos_stream-invalid" : `clawrouter-live-mythos_${id}-fixture-secret`;
const secret = id => "synthetic-mythos-" + id;
const upstreamUrl = "https://api.anthropic.com/v1/messages";
const nativePath = "/v1/native/anthropic/v1/messages";
const pathFor = (row, base) => base + (row.count ? "/count_tokens" : "");
const modifiers = id => id === "fast" ? { speed: "fast" } : id === "priority" ? { service_tier: "priority" } : id === "bad_geo" ? { inference_geo: "future" } : ["us", "global"].includes(id) ? { inference_geo: id } : {};
const fixtureText = readFileSync(new URL("./fixtures/openclaw-mythos5-contract.test.ts", import.meta.url), "utf8");
// Adapt only credential framing and a passive read-result observation. The
// original promise, result, receiver, operands and strict retirement remain.
const adaptations = [
  ['actual.headers.get("authorization")', 'actual.headers.get("x-api-key")'],
  ['authorization === "Bearer " + row.credential', 'authorization === row.credential'],
  ['bodySucceeded: () => boolean; current?', 'bodySucceeded: () => boolean; readProgress?: (owner: any, value: any) => void; current?'],
  ['if (value?.done === true) row.eof = true;', 'if (value?.done === true) row.eof = true; sdk?.readProgress?.(owner, value);'],
];
const lifetimeFixture = ownedLifetime(fixtureText, "mythos_cancel", adaptations);
const { observerSource, observerCode, marker, assembledFixture, preserveFailures, retire, createLifetimeObserver } = lifetimeFixture;

const workerOutcomePins = {"proxy.ts": "5212ac486eaa4625ca41b345b347ded27646d0500d418623e5f4e3765a223389", "proxy-response.ts": "ef5084c95b11e062cb00677f00ee3f2382268fce932ecaa06195b7bc6c7c2865", "http-operation.ts": "b530ed9b485191e2752d91a6f6384456f1ab551c97fef08d44919f507b221683"};
const { bundleWorkerOutcome: bundleMythosOutcome } = createWorkerOutcomeFixture(workerOutcomePins);

function routerFixture() {
  return `import handler from "./worker/index.ts"; export * from "./worker/index.ts";
import { putGrantCredentials } from "./worker/grant-credentials.ts";
import { HttpOperation } from "./worker/http-operation.ts";
import { qianfanOutcome } from "qianfan-outcome-witness";
${observerCode}
const cases = ${JSON.stringify(cases)}, ingress = createRequestBindings(), outbound = createRequestBindings();
let sourceCancellation, acceptedConsumer = false;
const lifetime = createLifetimeObserver(undefined, { ownerId: "mythos_cancel", source: () => acceptedConsumer ? sourceCancellation : undefined, outcome: op => qianfanOutcome.current.matches(op) });
qianfanOutcome.current = createWorkerOutcomeWitness(lifetime, ingress.bindings, outbound.bindings, HttpOperation);
for (const row of cases) {
  const id = "mythos_" + row.id;
  ingress.expect(id, "chat", ${JSON.stringify(nativePath)} + (row.count ? "/count_tokens" : ""), "POST", row.id === "invalid" ? "clawrouter-live-mythos_stream-invalid" : "clawrouter-live-" + id + "-fixture-secret");
  if (!row.denied) outbound.expect(id, "chat", ${JSON.stringify(upstreamUrl)} + (row.count ? "/count_tokens" : ""), "POST", "synthetic-mythos-" + row.id);
}
const originalFetch = globalThis.fetch;
lifetime.patch(globalThis, "fetch", function (...args) {
  const owner = outbound.claim(args[0], args[1], "chat");
  owner.ingress = ingress.bindings.find(row => row.id === owner.id && row.claimed);
  if (!owner.ingress) throw new Error("unbound Mythos outbound request");
  lifetime.signal(owner, args[1]?.signal ?? (args[0] instanceof Request ? args[0].signal : undefined));
  return lifetime.invoke("fetch", originalFetch, this, args, owner, response => lifetime.response(response, owner));
});
async function retire(request) {
  let accepted = false;
  try { await preserveFailures(async () => {
    const proof = await request.json(); sourceCancellation = proof.sourceCancellation; acceptedConsumer = proof.acceptedConsumer === true;
    await lifetime.join(); ingress.verify(); outbound.verify();
  }, [() => lifetime.restore()]); accepted = true; } catch (error) { lifetime.errors.push(error); }
  return Response.json({ ...lifetime.summary(), accepted, join: lifetime.joinDiagnostic() });
}
export default { ...handler, fetch(request, env, context) {
  const path = new URL(request.url).pathname;
  if (path === "/fixture/grants") return (async () => {
    for (const row of cases) if (row.id !== "invalid") await putGrantCredentials(env, "oauth/mythos_" + row.id + "/anthropic", { provider: "anthropic", kind: "api_key", enabled: true, credential: "synthetic-mythos-" + row.id });
    return new Response(null, { status: 204 });
  })();
  if (path === "/fixture/revoke") return (async () => {
    await putGrantCredentials(env, "oauth/mythos_revoked/anthropic", { provider: "anthropic", kind: "api_key", enabled: false, credential: "synthetic-mythos-revoked" });
    return new Response(null, { status: 204 });
  })();
  if (path === "/fixture/retire") return retire(request);
  if (![${JSON.stringify(nativePath)}, ${JSON.stringify(nativePath + "/count_tokens")}].includes(path)) return handler.fetch(request, { ...env, ANTHROPIC_API_KEY: "must-not-fallback" }, context);
  for (const row of ingress.bindings) if (row.url.startsWith("/")) row.url = new URL(request.url).origin + row.url;
  const owner = ingress.claim(request, undefined, "chat"); lifetime.signal(owner, request.signal);
  const waitUntil = context.waitUntil;
  lifetime.patch(context, "waitUntil", function (...args) { lifetime.watch("waitUntil", args[0], owner); return Reflect.apply(waitUntil, context, args); });
  return lifetime.invoke("handler", handler.fetch, handler, [request, { ...env, ANTHROPIC_API_KEY: "must-not-fallback" }, context], owner);
} };`;
}

function upstreamFixture() {
  return `${observerCode}
const lifetime = createLifetimeObserver(), bindings = createRequestBindings(), calls = [], owners = new Map();
for (const row of ${JSON.stringify(charged)}) bindings.expect("mythos_" + row.id, "chat", ${JSON.stringify(upstreamUrl)} + (row.count ? "/count_tokens" : ""), "POST", "synthetic-mythos-" + row.id);
async function serve(request, context, owner) {
  const body = await lifetime.invoke("request.json", request.json, request, [], owner);
  const id = owner.id.slice("mythos_".length), call = { id, url: request.url, authorization: request.headers.get("x-api-key"), body, cancelled: false, expired: false };
  calls.push(call); owners.set(owner, call);
  if (id === "count") return Response.json({ input_tokens: 17 });
  const frame = value => "event: " + value.type + "\\ndata: " + JSON.stringify(value) + "\\n\\n";
  const geo = id === "missing_geo" ? {} : { inference_geo: id === "global" ? "global" : "us" };
  const usage = { input_tokens: 400, cache_read_input_tokens: 100, cache_creation_input_tokens: 500,
    cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 300 }, output_tokens: 0, service_tier: "standard", ...geo };
  const events = [
    { type: "message_start", message: { id: "msg_synthetic", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage } },
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "synthetic reasoning" } },
    { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "synthetic-signature" } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "synthetic-answer" } },
    { type: "content_block_stop", index: 1 },
    ...(id === "error" ? [{ type: "error", error: { type: "api_error", message: "synthetic-upstream-error" } }] : id === "cancel" ? [] : [
      ...(id === "seed" ? [{ type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "tool_fixture", name: "lookup", input: {} } },
        { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"index":2}' } }, { type: "content_block_stop", index: 2 }] : []),
      { type: "message_delta", delta: { stop_reason: id === "refusal" ? "refusal" : id === "seed" ? "tool_use" : "end_turn", stop_sequence: null }, usage: { ...usage, output_tokens: 10 } },
      { type: "message_stop" },
    ]),
  ];
  const wire = events.map(frame).join("");
${streamAndRetireSource("Mythos", ownerId("cancel"))}`;
}

async function setup(mf) {
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  for (const row of cases.filter(row => row.id !== "invalid")) {
    const id = ownerId(row.id);
    await kv.put("policies/" + id, JSON.stringify({ enabled: true, generation: "fixture", providers: [row.id === "foreign" ? "openai" : "anthropic"],
      models: [row.id === "model_denied" ? "anthropic/claude-sonnet-5-5" : "anthropic/claude-mythos-5"],
      grantRouting: { eligibleGrants: { anthropic: ["anthropic"] }, environmentFallback: false },
      tenantId: "fixture", monthlyBudgetMicros: row.id === "budget" ? 0 : 10_000_000,
      budgetMode: "reserve", requestCostMicros: null, retainRequestContent: false }));
    await kv.put("credentials/" + id, JSON.stringify({ enabled: true, secretSha256: createHash("sha256").update("fixture-secret").digest("hex"), policyId: id, policyGeneration: "fixture" }));
  }
  await kv.put("connections/anthropic", JSON.stringify({ providerId: "anthropic", enabled: true, monthlyBudgetMicros: 100_000_000 }));
  const origin = String(await mf.ready).replace(/\/$/, "");
  assert.equal((await fetch(origin + "/fixture/grants")).status, 204);
  const response = await fetch(origin + "/v1/catalog", { headers: { authorization: "Bearer " + token("stream") } });
  assert.equal(response.status, 200); const catalog = await response.json(), provider = catalog.providers.find(row => row.id === "anthropic");
  assert.equal(catalog.scope.credentialId, ownerId("stream"));
  assert.deepEqual(provider.models.map(row => row.id), ["anthropic/claude-mythos-5"]);
  assert.ok(provider.offers.some(row => row.modelId === "anthropic/claude-mythos-5" && row.routeKind === "native" && row.eligible));
  return origin;
}

async function countTokens(origin) {
  const response = await fetch(origin + nativePath + "/count_tokens", { method: "POST", headers: { "x-api-key": token("count"), "content-type": "application/json" },
    body: JSON.stringify({ model: models[0], messages: [{ role: "user", content: "Synthetic count" }] }) });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { input_tokens: 17 });
}

async function verifyCallsAndUsage(mf, origin, native) {
  const calls = await (await (await mf.getWorker("upstream")).fetch("https://fixture.example/state")).json();
  assert.deepEqual(calls.map(call => call.id).sort(), charged.map(row => row.id).sort());
  for (const call of calls) {
    const row = cases.find(row => row.id === call.id); assert.ok(row);
    assert.equal(call.url, pathFor(row, upstreamUrl)); assert.equal(call.authorization, secret(row.id));
    assert.equal(call.body.model, row.model); assert.notEqual(call.expired, true);
    if (!row.count) {
      assert.equal(call.body.max_tokens, row.max); assert.equal(call.body.stream, true);
      assert.equal(call.body.inference_geo, modifiers(row.id).inference_geo);
      if (native) {
        assert.equal(call.body.thinking.type, "adaptive");
        assert.equal(call.body.output_config.effort, ["low", "medium", "high", "xhigh", "max"].includes(row.id) ? row.id : row.id === "minimal" ? "low" : "high");
        const blocks = call.body.messages.flatMap(message => Array.isArray(message.content) ? message.content : []);
        if (["replay", "cross"].includes(row.id)) {
          const thinking = blocks.filter(block => block.type === "thinking");
          assert.equal(thinking.length, row.id === "replay" ? 1 : 0);
          if (thinking.length) assert.equal(thinking[0].signature, "synthetic-signature");
          const tool = blocks.find(block => block.type === "tool_use"), result = blocks.find(block => block.type === "tool_result");
          assert.equal(tool.id, "tool_fixture"); assert.deepEqual(tool.input, { index: 2 }); assert.equal(result.tool_use_id, tool.id);
        }
        const images = blocks.filter(block => block.type === "image");
        assert.equal(images.length, row.id === "image" ? 1 : 0);
        if (images.length) assert.equal(images[0].source.media_type, "image/png");
      }
    } else assert.equal(call.body.stream, undefined);
    assert.doesNotMatch(JSON.stringify(call), /clawrouter-live-|must-not-fallback/);
  }
  for (const row of cases.filter(row => row.id !== "invalid")) {
    let usage;
    for (let attempt = 0; attempt < 150; attempt++) {
      usage = await (await fetch(origin + "/v1/usage", { headers: { authorization: "Bearer " + token(row.id) } })).json();
      if (usage.usage.events.length === 1) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(usage.usage.events.length, 1, row.id + " authenticated attempt receipt");
    const [event] = usage.usage.events;
    assert.equal(event.credential_id, ownerId(row.id)); assert.equal(event.policy_id, ownerId(row.id));
    const incomplete = ["error", "cancel"].includes(row.id);
    const cost = row.denied || row.count ? 0 : incomplete ? event.reserved_cost_micros : row.id === "global" ? 13100 : 14410;
    assert.equal(event.actual_cost_micros, cost, row.id); assert.equal(usage.budget.spentMicros, cost, row.id);
    if (!row.denied) {
      assert.equal(event.provider, "anthropic"); assert.equal(event.model, "anthropic/claude-mythos-5");
      if (!row.count) {
        assert.ok(cost > 0); assert.equal(event.status, row.id === "error" ? "provider_error" : row.id === "cancel" ? "client_error" : "success");
        assert.equal(event.cost_basis, incomplete ? "manifest_reservation" : "manifest_pricing");
        if (!incomplete) assert.deepEqual([event.input_tokens, event.cached_input_tokens, event.cache_write_input_tokens, event.output_tokens], [1000,100,500,10]);
      } else { assert.equal(event.status, "success"); assert.equal(event.reserved_cost_micros, 0); }
    } else assert.notEqual(event.status, "success");
    assert.doesNotMatch(JSON.stringify(event), /synthetic-tool-result|synthetic-mythos|fixture-secret|must-not-fallback/);
  }
}

testOwnedLifetime(phase + " Mythos", lifetimeFixture, {
  upstreamFixture, upstreamUrl, secret, deadline: /Mythos source deadline/,
  cancelBody: { model: models[0], messages: [], stream: true },
  headers: credential => ({ "x-api-key": credential }),
});

test(phase + " Mythos native assembly uses the exact owned observer and a unique pinned workflow row", () => {
  assert.ok(!assembledFixture.includes(marker)); assert.equal(assembledFixture.split(observerSource).length, 2);
  assert.doesNotThrow(() => stripTypeScriptTypes(assembledFixture));
  const workflow = parse(readFileSync(new URL("../.github/workflows/openclaw-contract.yml", import.meta.url), "utf8"));
  const rows = consumerRows;
  assert.equal(new Set(rows.map(row => row.consumer)).size, rows.length);
  assert.deepEqual(rows.filter(row => row.consumer === "mythos5"), [{ consumer: "mythos5", ref: sourceHead, test: "test/openclaw-mythos5.test.mjs" }]);
  assert.equal(workflow.jobs.consumer.strategy["max-parallel"], 4);
  const provider = snapshot.providers.find(row => row.id === "anthropic");
  assert.ok(provider.models.some(row => row.upstream === models[0]));
  assert.equal(cases.length, 27);
  assert.ok(assembledFixture.includes('assert.equal(process.env.CLAWROUTER_MYTHOS_CONTRACT, "mythos5")'));
  assert.ok(assembledFixture.includes('console.log("MYTHOS_CANCEL_RETIRED mythos5")'));
  const chat = provider.endpoints.find(row => row.id === "messages");
  assert.equal(nativePath, "/v1/native/anthropic" + chat.path);
  assert.equal(upstreamUrl, provider.base_urls.default + chat.path);
});

test(phase + " Mythos fixture admits the actual registered named Anthropic catalog by reference", () => {
  const start = fixtureText.indexOf("function registeredMythosCatalog("), end = fixtureText.indexOf("async function start(", start);
  assert.ok(start >= 0 && end > start);
  const read = new Function("assert", stripTypeScriptTypes(fixtureText.slice(start, end)) + ";return registeredMythosCatalog;")(assert);
  const provider = { api: "anthropic-messages", models: [] };
  assert.equal(read({ providers: { anthropic: provider } }), provider);
  for (const value of [undefined, null, {}, { provider }, { provider: null }]) assert.throws(() => read(value));
});

test(phase + " Mythos replay negative binds both requested and actual serving identities", () => {
  const begin = fixtureText.indexOf("function replayAssistant("), end = fixtureText.indexOf("async function start(", begin);
  const replay = new Function(stripTypeScriptTypes(fixtureText.slice(begin, end)) + ";return replayAssistant;")();
  const content = [{ type: "thinking", thinkingSignature: "synthetic-signature" }];
  const original = Object.freeze({ model: models[0], responseModel: models[0], content });
  assert.equal(replay(original, false), original);
  const foreign = replay(original, true);
  assert.equal(foreign.model, "claude-sonnet-4-6"); assert.equal(foreign.responseModel, foreign.model);
  assert.equal(foreign.content, content); assert.equal(original.responseModel, models[0]);
});

test(phase + " Mythos passive read progress preserves original identity and falsey observer faults", async () => {
  for (const fail of [false, true]) {
    const owner = {}, value = { done: true }, original = Promise.resolve(value), seen = [];
    const reader = { closed: Promise.resolve(), read() { assert.equal(this, reader); return original; }, cancel() {}, releaseLock() {} };
    const response = { body: { locked: false, getReader() { return reader; }, cancel() {} } };
    const life = createLifetimeObserver({ bindings: [], bodySucceeded: () => true, readProgress(actualOwner, actualValue) {
      seen.push([actualOwner, actualValue]); if (fail) throw undefined;
    } });
    life.response(response, owner); const acquired = response.body.getReader();
    assert.equal(acquired.read(), original); assert.equal(await original, value); await Promise.resolve();
    assert.deepEqual(seen, [[owner, value]]); acquired.releaseLock();
    if (fail) await assert.rejects(life.join(), error => error.errors.includes(undefined)); else await life.join();
    life.restore();
  }
});

test(phase + " Mythos real Worker pricing, denials, fragmented responses and cancellation retire independently", { timeout: 120_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-mythos-worker-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleMythosOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    for (const row of cases.filter(row => !row.count)) {
      if (row.id === "revoked") assert.equal((await fetch(origin + "/fixture/revoke", { method: "POST" })).status, 204);
      const controller = new AbortController();
      const response = await fetch(origin + nativePath, { method: "POST", signal: controller.signal, headers: { "x-api-key": token(row.id), "content-type": "application/json" },
        body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: "synthetic Mythos fixture" }], stream: true, max_tokens: row.max, ...modifiers(row.id) }) });
      if (row.denied) { assert.ok(response.status >= 400, row.id); await response.text(); continue; }
      assert.equal(response.status, 200, row.id);
      if (row.id === "cancel") {
        const reader = response.body.getReader(); let delivered = "";
        while (!delivered.includes("synthetic-answer")) { const next = await reader.read(); assert.equal(next.done, false); delivered += new TextDecoder().decode(next.value); }
        assert.match(delivered, /synthetic-answer/);
        const originalRead = reader.read(); controller.abort(); await Promise.allSettled([originalRead, reader.closed]); reader.releaseLock();
      } else assert.match(await response.text(), /synthetic-answer/);
    }
    await countTokens(origin);
    await verifyCallsAndUsage(mf, origin, false); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});

async function runNative(t, fixture, origin, invoke = runOpenClawConsumer) {
    let receipts = 0;
    const observed = new Proxy(t, { get(target, key, receiver) { if (key !== "diagnostic") return Reflect.get(target, key, receiver);
      return text => { receipts += text.split("\n").filter(line => line.trim() === "MYTHOS_CANCEL_RETIRED " + phase).length; t.diagnostic(text); };
    } });
    await invoke(observed, { source, sourceHead, fixture: pathToFileURL(fixture), testPath: "extensions/anthropic/worker-contract.test.ts",
      env: { CLAWROUTER_CONTRACT_ORIGIN: origin, CLAWROUTER_MYTHOS_CONTRACT: phase, ANTHROPIC_API_KEY: "must-not-fallback", OPENAI_API_KEY: "must-not-fallback", NO_COLOR: "1" } });
    assert.equal(receipts, 1, "actual native cancellation and independent SDK cleanup receipt");
}

test(phase + " Mythos native runner binds its phase, credentials and exact cancellation receipt", async () => {
  const origin = "https://fixture.example";
  const invoke = lines => async (context, options) => {
    assert.equal(options.sourceHead, sourceHead);
    assert.equal(options.testPath, "extensions/anthropic/worker-contract.test.ts");
    assert.equal(options.env.CLAWROUTER_MYTHOS_CONTRACT, phase);
    assert.equal(options.env.CLAWROUTER_CONTRACT_ORIGIN, origin);
    assert.equal(options.env.ANTHROPIC_API_KEY, "must-not-fallback");
    assert.equal(options.env.FIREWORKS_API_KEY, undefined);
    assert.equal(options.env.MINIMAX_API_KEY, undefined);
    assert.equal(options.env.OPENAI_API_KEY, "must-not-fallback");
    for (const line of lines) context.diagnostic(line);
  };
  const receipt = "MYTHOS_CANCEL_RETIRED " + phase;
  const foreign = "MYTHOS_CANCEL_RETIRED foreign";
  await runNative({ diagnostic() {} }, "/synthetic/mythos.test.ts", origin, invoke([foreign, receipt]));
  for (const lines of [[], [foreign], ["MISTRAL_CANCEL_RETIRED"], [receipt, receipt]])
    await assert.rejects(runNative({ diagnostic() {} }, "/synthetic/mythos.test.ts", origin, invoke(lines)));
});

test(phase + " actual registered Mythos native SDK through Worker and SQLite", { skip: !source, timeout: 300_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-mythos-sdk-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleMythosOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    const fixture = join(temporary, "mythos-contract.test.ts"); await writeFile(fixture, assembledFixture, { flag: "wx", mode: 0o600 });
    await runNative(t, fixture, origin);
    await countTokens(origin);
    await verifyCallsAndUsage(mf, origin, true); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});
