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
import { chatRouterSource, ownedLifetime, streamAndRetireSource, testOwnedLifetime } from "./helpers/openclaw-owned-lifetime.mjs";
import { runOpenClawConsumer } from "./helpers/openclaw-consumer.mjs";
import { startBundledWorkerdFixture } from "./helpers/workerd.mjs";

const source = process.env.CLAWROUTER_OPENCLAW_CHECKOUT;
const sourceHead = "d8bb939408aa4d2be7df0161748edb52ebf3b1fb";
const phase = "fast", models = ["accounts/fireworks/routers/glm-5p3-fast"];
const cases = [
  ...["stream", "simple", "default", "auto", "flex", "missing_tier", "missing_cache", "error", "cancel"].map(id => ({ id, model: models[0], max: 128, ...(["default", "auto", "flex"].includes(id) ? { tier: id } : {}) })),
  ...["invalid", "foreign", "budget", "model_denied", "priority", "fast", "future"].map(id => ({ id, model: models[0], max: 128, denied: true, ...(["priority", "fast", "future"].includes(id) ? { tier: id } : {}) })),
];
const charged = cases.filter(row => !row.denied), ownerId = id => "fireworks_" + id;
const token = id => id === "invalid" ? "clawrouter-live-fireworks_stream-invalid" : `clawrouter-live-fireworks_${id}-fixture-secret`;
const secret = id => "synthetic-fireworks-" + id;
const upstreamUrl = "https://api.fireworks.ai/inference/v1/chat/completions";
const nativePath = "/v1/native/fireworks/v1/chat/completions";
const fixtureText = readFileSync(new URL("./fixtures/openclaw-fireworks-fast-contract.test.ts", import.meta.url), "utf8");
const lifetimeFixture = ownedLifetime(fixtureText, "fireworks_cancel");
const { observerSource, observerCode, marker, assembledFixture, preserveFailures, retire } = lifetimeFixture;

const workerOutcomePins = {"proxy.ts": "d85673e5b20fe1d7890efe3a09c189b718d079bf4c1ccf08e65c60f95f5a2f38", "proxy-response.ts": "de8adfb470b8f9f0bd98fcc5271f35a4df730c20805f112f7ec75a8b0cd666e2", "http-operation.ts": "b530ed9b485191e2752d91a6f6384456f1ab551c97fef08d44919f507b221683"};
const { bundleWorkerOutcome: bundleFireworksOutcome } = createWorkerOutcomeFixture(workerOutcomePins);

function routerFixture() {
  return chatRouterSource({
    observerCode, cases, nativePath, upstreamUrl,
    provider: "fireworks", label: "Fireworks", invalidToken: "clawrouter-live-fireworks_stream-invalid",
    fallbackKey: "FIREWORKS_API_KEY", fallbackValue: "must-not-fallback",
  });
}

function upstreamFixture() {
  return `${observerCode}
const lifetime = createLifetimeObserver(), bindings = createRequestBindings(), calls = [], owners = new Map();
for (const row of ${JSON.stringify(charged)}) bindings.expect("fireworks_" + row.id, "chat", ${JSON.stringify(upstreamUrl)}, "POST", "synthetic-fireworks-" + row.id);
async function serve(request, context, owner) {
  const body = await lifetime.invoke("request.json", request.json, request, [], owner);
  const id = owner.id.slice("fireworks_".length), call = { id, url: request.url, authorization: request.headers.get("authorization"), body, cancelled: false, expired: false };
  calls.push(call); owners.set(owner, call);
  const frame = value => "data: " + JSON.stringify(value) + "\\n\\n";
  const chunk = delta => ({ id: "synthetic_fireworks", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta, finish_reason: null }] });
  const first = frame(chunk({ role: "assistant", content: "synthetic-answer" }));
  const wire = first + (id === "error" ? frame({ error: { message: "synthetic-upstream-error", code: "server_error" } })
    : id === "cancel" ? "" : frame({ ...chunk({}), choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      ...(id === "missing_tier" ? {} : { service_tier: "default" }),
      usage: { prompt_tokens: 1000, ...(id === "missing_cache" ? {} : { prompt_tokens_details: { cached_tokens: 500 } }), completion_tokens: 100, total_tokens: 1100 } }) + "data: [DONE]\\n\\n");
${streamAndRetireSource("Fireworks", ownerId("cancel"))}`;
}

async function setup(mf) {
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  for (const row of cases.filter(row => row.id !== "invalid")) {
    const id = ownerId(row.id);
    await kv.put("policies/" + id, JSON.stringify({ enabled: true, generation: "fixture", providers: [row.id === "foreign" ? "openai" : "fireworks"],
      models: [row.id === "model_denied" ? "fireworks/glm-5.2" : "fireworks/glm-5.3-fast"],
      grantRouting: { eligibleGrants: { fireworks: ["fireworks"] }, environmentFallback: false },
      tenantId: "fixture", monthlyBudgetMicros: row.id === "budget" ? 0 : 10_000_000,
      budgetMode: "reserve", requestCostMicros: null, retainRequestContent: false }));
    await kv.put("credentials/" + id, JSON.stringify({ enabled: true, secretSha256: createHash("sha256").update("fixture-secret").digest("hex"), policyId: id, policyGeneration: "fixture" }));
  }
  await kv.put("connections/fireworks", JSON.stringify({ providerId: "fireworks", enabled: true, monthlyBudgetMicros: 100_000_000 }));
  const origin = String(await mf.ready).replace(/\/$/, "");
  assert.equal((await fetch(origin + "/fixture/grants")).status, 204);
  const response = await fetch(origin + "/v1/catalog", { headers: { authorization: "Bearer " + token("stream") } });
  assert.equal(response.status, 200); const catalog = await response.json(), provider = catalog.providers.find(row => row.id === "fireworks");
  assert.equal(catalog.scope.credentialId, ownerId("stream"));
  assert.deepEqual(provider.models.map(row => row.id), ["fireworks/glm-5.3-fast"]);
  assert.ok(provider.offers.some(row => row.modelId === "fireworks/glm-5.3-fast" && row.routeKind === "native" && row.eligible));
  return origin;
}

async function verifyCallsAndUsage(mf, origin, native) {
  const calls = await (await (await mf.getWorker("upstream")).fetch("https://fixture.example/state")).json();
  assert.deepEqual(calls.map(call => call.id).sort(), charged.map(row => row.id).sort());
  for (const call of calls) {
    const row = cases.find(row => row.id === call.id); assert.ok(row);
    assert.equal(call.url, upstreamUrl); assert.equal(call.authorization, "Bearer " + secret(row.id));
    assert.equal(call.body.model, row.model); assert.equal(call.body.max_tokens ?? call.body.max_completion_tokens, row.max);
    assert.equal(call.body.stream, true); assert.notEqual(call.expired, true);
    assert.equal(call.body.service_tier, row.tier);
    for (const key of ["temperature", "top_p", "thinking", "output_config"]) assert.equal(call.body[key], undefined, key);
    if (native) {
      assert.ok(call.body.messages.some(message => ["system", "developer"].includes(message.role) && message.content === "Synthetic instructions"));
      const tool = call.body.messages.find(message => message.role === "tool"), prior = call.body.messages.find(message => message.tool_calls?.length);
      assert.equal(tool?.tool_call_id, "callfixture"); assert.equal(prior.tool_calls[0].id, tool.tool_call_id);
      assert.equal(tool.content, "synthetic-tool-result"); assert.equal(call.body.tools[0].function.name, "lookup");
      assert.ok(call.body.messages.every(message => message.reasoning_content === undefined));
      const images = call.body.messages.flatMap(message => Array.isArray(message.content) ? message.content.filter(part => part.type === "image_url").map(part => part.image_url.url) : []);
      assert.deepEqual(images, []);
    }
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
    const incomplete = ["error", "cancel"].includes(row.id), reserved = incomplete || row.id === "missing_tier";
    const cost = row.denied ? 0 : reserved ? event.reserved_cost_micros : row.id === "missing_cache" ? 2760 : 1905;
    assert.equal(event.actual_cost_micros, cost, row.id); assert.equal(usage.budget.spentMicros, cost, row.id);
    if (!row.denied) {
      assert.ok(cost > 0); assert.equal(event.provider, "fireworks"); assert.equal(event.model, "fireworks/glm-5.3-fast");
      assert.equal(event.status, row.id === "error" ? "provider_error" : row.id === "cancel" ? "client_error" : "success");
      assert.equal(event.cost_basis, reserved ? "manifest_reservation" : "manifest_pricing");
      assert.deepEqual([event.input_tokens, event.output_tokens, event.total_tokens], incomplete ? [null, null, null] : [1000, 100, 1100]);
      if (!incomplete) assert.equal(event.cached_input_tokens, row.id === "missing_cache" ? null : 500);
    } else assert.notEqual(event.status, "success");
    assert.doesNotMatch(JSON.stringify(event), /synthetic-tool-result|synthetic-fireworks|fixture-secret|must-not-fallback/);
  }
}

testOwnedLifetime(phase + " Fireworks", lifetimeFixture, {
  upstreamFixture, upstreamUrl, secret, deadline: /Fireworks source deadline/,
  cancelBody: { model: models[0], messages: [], stream: true },
});

test(phase + " Fireworks native assembly uses the exact owned observer and a unique pinned workflow row", () => {
  assert.ok(!assembledFixture.includes(marker)); assert.equal(assembledFixture.split(observerSource).length, 2);
  assert.doesNotThrow(() => stripTypeScriptTypes(assembledFixture));
  const workflow = parse(readFileSync(new URL("../.github/workflows/openclaw-contract.yml", import.meta.url), "utf8"));
  const rows = consumerRows;
  assert.equal(new Set(rows.map(row => row.consumer)).size, rows.length);
  assert.deepEqual(rows.filter(row => row.consumer === "fireworks-fast"), [{ consumer: "fireworks-fast", ref: sourceHead, test: "test/openclaw-fireworks-fast.test.mjs" }]);
  assert.equal(workflow.jobs.consumer.strategy["max-parallel"], 4);
  const provider = snapshot.providers.find(row => row.id === "fireworks");
  assert.deepEqual(provider.models.map(row => row.upstream), ["accounts/fireworks/models/glm-5p2", "accounts/fireworks/models/gpt-oss-120b", models[0], "accounts/fireworks/models/glm-5p3"]);
  assert.equal(cases.length, 16);
  assert.ok(assembledFixture.includes('assert.equal(process.env.CLAWROUTER_FIREWORKS_CONTRACT, "fast")'));
  assert.ok(assembledFixture.includes('console.log("FIREWORKS_CANCEL_RETIRED fast")'));
  const chat = provider.endpoints.find(row => row.id === "chat_completions");
  assert.equal(nativePath, "/v1/native/fireworks" + chat.path);
  assert.equal(upstreamUrl, provider.base_urls.default + chat.path);
});

test(phase + " Fireworks fixture admits the actual registered single-provider catalog by reference", () => {
  const start = fixtureText.indexOf("function registeredFireworksCatalog("), end = fixtureText.indexOf("async function start(", start);
  assert.ok(start >= 0 && end > start);
  const read = new Function("assert", stripTypeScriptTypes(fixtureText.slice(start, end)) + ";return registeredFireworksCatalog;")(assert);
  const provider = { api: "openai-completions", models: [] };
  assert.equal(read({ provider }), provider);
  for (const value of [undefined, null, {}, { providers: { fireworks: provider } }, { provider: null }]) assert.throws(() => read(value));
});

test(phase + " Fireworks real Worker pricing, denials, fragmented responses and cancellation retire independently", { timeout: 120_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-fireworks-worker-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleFireworksOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    for (const row of cases) {
      const controller = new AbortController();
      const response = await fetch(origin + nativePath, { method: "POST", signal: controller.signal, headers: { authorization: "Bearer " + token(row.id), "content-type": "application/json" },
        body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: "synthetic Fireworks fixture" }], stream: true, max_tokens: row.max, ...(row.tier ? { service_tier: row.tier } : {}) }) });
      if (row.denied) { assert.ok(response.status >= 400, row.id); await response.text(); continue; }
      assert.equal(response.status, 200, row.id);
      if (row.id === "cancel") {
        const reader = response.body.getReader(); let delivered = "";
        while (!delivered.includes("\n\n")) { const next = await reader.read(); assert.equal(next.done, false); delivered += new TextDecoder().decode(next.value); }
        assert.match(delivered, /synthetic-answer/);
        const originalRead = reader.read(); controller.abort(); await Promise.allSettled([originalRead, reader.closed]); reader.releaseLock();
      } else assert.match(await response.text(), /synthetic-answer/);
    }
    await verifyCallsAndUsage(mf, origin, false); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});

async function runNative(t, fixture, origin, invoke = runOpenClawConsumer) {
    let receipts = 0;
    const observed = new Proxy(t, { get(target, key, receiver) { if (key !== "diagnostic") return Reflect.get(target, key, receiver);
      return text => { receipts += text.split("\n").filter(line => line.trim() === "FIREWORKS_CANCEL_RETIRED " + phase).length; t.diagnostic(text); };
    } });
    await invoke(observed, { source, sourceHead, fixture: pathToFileURL(fixture), testPath: "extensions/fireworks/worker-contract.test.ts",
      env: { CLAWROUTER_CONTRACT_ORIGIN: origin, CLAWROUTER_FIREWORKS_CONTRACT: phase, FIREWORKS_API_KEY: "must-not-fallback", OPENAI_API_KEY: "must-not-fallback", NO_COLOR: "1" } });
    assert.equal(receipts, 1, "actual native cancellation and independent SDK cleanup receipt");
}

test(phase + " Fireworks native runner binds its phase, credentials and exact cancellation receipt", async () => {
  const origin = "https://fixture.example";
  const invoke = lines => async (context, options) => {
    assert.equal(options.sourceHead, sourceHead);
    assert.equal(options.testPath, "extensions/fireworks/worker-contract.test.ts");
    assert.equal(options.env.CLAWROUTER_FIREWORKS_CONTRACT, phase);
    assert.equal(options.env.CLAWROUTER_CONTRACT_ORIGIN, origin);
    assert.equal(options.env.FIREWORKS_API_KEY, "must-not-fallback");
    assert.equal(options.env.MISTRAL_API_KEY, undefined);
    assert.equal(options.env.MINIMAX_API_KEY, undefined);
    assert.equal(options.env.OPENAI_API_KEY, "must-not-fallback");
    for (const line of lines) context.diagnostic(line);
  };
  const receipt = "FIREWORKS_CANCEL_RETIRED " + phase;
  const foreign = "FIREWORKS_CANCEL_RETIRED foreign";
  await runNative({ diagnostic() {} }, "/synthetic/fireworks.test.ts", origin, invoke([foreign, receipt]));
  for (const lines of [[], [foreign], ["MISTRAL_CANCEL_RETIRED"], [receipt, receipt]])
    await assert.rejects(runNative({ diagnostic() {} }, "/synthetic/fireworks.test.ts", origin, invoke(lines)));
});

test(phase + " actual registered Fireworks native SDK through Worker and SQLite", { skip: !source, timeout: 300_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-fireworks-sdk-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleFireworksOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    const fixture = join(temporary, "fireworks-contract.test.ts"); await writeFile(fixture, assembledFixture, { flag: "wx", mode: 0o600 });
    await runNative(t, fixture, origin);
    await verifyCallsAndUsage(mf, origin, true); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});

