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
const models = ["codestral-latest", "devstral-medium-latest", "mistral-large-latest", "mistral-medium-2508", "mistral-small-latest"];
const tierCosts = { [models[0]]: [5, 9], [models[2]]: [12, 21], [models[4]]: [3, 6] };
const cases = [
  ...models.map((model, index) => ({ id: `card${index}`, model })),
  ...[2, 4].map(index => ({ id: `image${index}`, model: models[index], image: true })),
  ...["minimal", "high"].map(reasoning => ({ id: reasoning, model: models[4], reasoning })),
  ...[0, 4].flatMap(index => ["standard", "standard_only", "priority", "auto"].map(tier => ({ id: `tier${index}_${tier}`, model: models[index], tier }))),
  ...["standard_only", "auto", "priority", "fast", "standard"].map(tier => ({ id: `tier2_${tier}`, model: models[2], tier, denied: tier === "standard" })),
  ...[1, 3].map(index => ({ id: `retired${index}`, model: models[index], denied: true })),
  ...["invalid", "foreign", "unknown_tier"].map(id => ({ id, model: models[0], denied: true, ...(id === "unknown_tier" ? { tier: "future" } : {}) })),
  ...["error", "cancel"].map(id => ({ id, model: models[0] })),
];
const charged = cases.filter(row => !row.denied), ownerId = id => "mistral_" + id;
const token = id => id === "invalid" ? "clawrouter-live-mistral_card0-invalid" : `clawrouter-live-mistral_${id}-fixture-secret`;
const secret = id => "synthetic-mistral-" + id;
const upstreamUrl = "https://api.mistral.ai/v1/chat/completions";
const nativePath = "/v1/native/mistral/v1/chat/completions";
const fixtureText = readFileSync(new URL("./fixtures/openclaw-mistral-frozen-chat-contract.test.ts", import.meta.url), "utf8");
const lifetimeFixture = ownedLifetime(fixtureText, "mistral_cancel");
const { observerSource, observerCode, marker, assembledFixture, preserveFailures, retire } = lifetimeFixture;

const workerOutcomePins = {"proxy.ts": "d85673e5b20fe1d7890efe3a09c189b718d079bf4c1ccf08e65c60f95f5a2f38", "proxy-response.ts": "de8adfb470b8f9f0bd98fcc5271f35a4df730c20805f112f7ec75a8b0cd666e2", "http-operation.ts": "b530ed9b485191e2752d91a6f6384456f1ab551c97fef08d44919f507b221683"};
const { bundleWorkerOutcome: bundleMistralOutcome } = createWorkerOutcomeFixture(workerOutcomePins);

function routerFixture() {
  return chatRouterSource({
    observerCode, cases, nativePath, upstreamUrl,
    provider: "mistral", label: "Mistral", invalidToken: "clawrouter-live-mistral_card0-invalid",
    fallbackKey: "MISTRAL_API_KEY", fallbackValue: "must-not-fallback",
  });
}

function upstreamFixture() {
  return `${observerCode}
const lifetime = createLifetimeObserver(), bindings = createRequestBindings(), calls = [], owners = new Map();
for (const row of ${JSON.stringify(charged)}) bindings.expect("mistral_" + row.id, "chat", ${JSON.stringify(upstreamUrl)}, "POST", "synthetic-mistral-" + row.id);
async function serve(request, context, owner) {
  const body = await lifetime.invoke("request.json", request.json, request, [], owner);
  const id = owner.id.slice("mistral_".length), call = { id, url: request.url, authorization: request.headers.get("authorization"), body, cancelled: false, expired: false };
  calls.push(call); owners.set(owner, call);
  const frame = value => "data: " + JSON.stringify(value) + "\\n\\n";
  const served = ["card1", "card3"].includes(id) ? "mistral-medium-3-5" : body.model;
  const chunk = delta => ({ id: "synthetic_mistral", object: "chat.completion.chunk", model: served, choices: [{ index: 0, delta, finish_reason: null }] });
  const reasoning = ["minimal", "high"].includes(id);
  const first = frame(chunk({ role: "assistant", content: reasoning ? [{ type: "thinking", thinking: [{ type: "text", text: "synthetic-reasoning" }] }, { type: "text", text: "synthetic-answer" }] : "synthetic-answer" }));
  const tier = ["priority", "fast", "auto"].includes(body.service_tier) ? "priority" : "standard";
  const wire = first + (id === "error" ? frame({ error: { message: "synthetic-upstream-error", code: "server_error" } })
    : id === "cancel" ? "" : frame({ ...chunk({}), choices: [{ index: 0, delta: {}, finish_reason: "stop" }], service_tier: tier, usage: { prompt_tokens: 11, prompt_tokens_details: { cached_tokens: 4 }, completion_tokens: 3, total_tokens: 14 } }) + "data: [DONE]\\n\\n");
${streamAndRetireSource("Mistral", ownerId("cancel"))}`;
}

async function setup(mf) {
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  for (const row of cases.filter(row => row.id !== "invalid")) {
    const id = ownerId(row.id);
    await kv.put(`policies/${id}`, JSON.stringify({ enabled: true, generation: "fixture", providers: [row.id === "foreign" ? "openai" : "mistral"], models: ["mistral/" + row.model],
      tenantId: "fixture", monthlyBudgetMicros: 1_000_000, budgetMode: "reserve", requestCostMicros: row.tier || row.id.startsWith("retired") ? null : 7, retainRequestContent: false }));
    await kv.put(`credentials/${id}`, JSON.stringify({ enabled: true, secretSha256: createHash("sha256").update("fixture-secret").digest("hex"), policyId: id, policyGeneration: "fixture" }));
  }
  await kv.put("connections/mistral", JSON.stringify({ providerId: "mistral", enabled: true }));
  const origin = String(await mf.ready).replace(/\/$/, "");
  assert.equal((await fetch(origin + "/fixture/grants")).status, 204); return origin;
}

async function verifyCallsAndUsage(mf, origin, native) {
  const calls = await (await (await mf.getWorker("upstream")).fetch("https://fixture.example/state")).json();
  assert.deepEqual(calls.map(call => call.id).sort(), charged.map(row => row.id).sort());
  for (const call of calls) {
    const row = cases.find(row => row.id === call.id); assert.ok(row);
    assert.equal(call.url, upstreamUrl); assert.equal(call.authorization, "Bearer " + secret(row.id));
    assert.equal(call.body.model, row.model); assert.equal(call.body.max_tokens, 128); assert.equal(call.body.max_completion_tokens, undefined);
    assert.equal(call.body.stream, true); assert.notEqual(call.expired, true);
    if (row.tier) assert.equal(call.body.service_tier, row.tier);
    if (row.reasoning) assert.equal(call.body.reasoning_effort, row.reasoning === "minimal" ? "none" : "high");
    if (native) {
      const tool = call.body.messages.find(message => message.role === "tool"), prior = call.body.messages.find(message => message.tool_calls?.length);
      assert.match(tool?.tool_call_id ?? "", /^[a-zA-Z0-9]{9}$/); assert.equal(prior.tool_calls[0].id, tool.tool_call_id);
      assert.equal(tool.content, "synthetic-tool-result"); assert.equal(call.body.tools[0].function.name, "lookup");
      if (row.image) assert.ok(call.body.messages.some(message => Array.isArray(message.content) && message.content.some(part => part.type === "image_url")));
    }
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
    const cost = row.denied ? 0 : row.tier ? tierCosts[row.model][["priority", "fast", "auto"].includes(row.tier) ? 1 : 0] : 7;
    assert.equal(event.actual_cost_micros, cost, row.id); assert.equal(usage.budget.spentMicros, cost, row.id);
    if (!row.denied) {
      assert.equal(event.provider, "mistral"); assert.equal(event.model, "mistral/" + row.model);
      assert.equal(event.status, row.id === "error" ? "provider_error" : row.id === "cancel" ? "client_error" : "success");
      if (row.tier) { assert.equal(event.cost_basis, "manifest_pricing"); assert.deepEqual([event.input_tokens, event.output_tokens, event.total_tokens], [11, 3, 14]); }
      else assert.equal(event.cost_basis, "policy_fixed");
    } else assert.notEqual(event.status, "success");
    assert.doesNotMatch(JSON.stringify(event), /synthetic-tool-result|synthetic-mistral|fixture-secret|must-not-fallback/);
  }
}

testOwnedLifetime("Mistral", lifetimeFixture, {
  upstreamFixture, upstreamUrl, secret, deadline: /Mistral source deadline/,
  cancelBody: { model: models[0], messages: [], stream: true },
});

test("Mistral native assembly uses the exact owned observer and a unique pinned workflow row", () => {
  assert.ok(!assembledFixture.includes(marker)); assert.equal(assembledFixture.split(observerSource).length, 2);
  assert.doesNotThrow(() => stripTypeScriptTypes(assembledFixture));
  const workflow = parse(readFileSync(new URL("../.github/workflows/openclaw-contract.yml", import.meta.url), "utf8"));
  const rows = consumerRows;
  assert.equal(new Set(rows.map(row => row.consumer)).size, rows.length);
  assert.deepEqual(rows.filter(row => row.consumer === "mistral-frozen-chat"), [{ consumer: "mistral-frozen-chat", ref: sourceHead, test: "test/openclaw-mistral-frozen-chat.test.mjs" }]);
  assert.equal(workflow.jobs.consumer.strategy["max-parallel"], 4);
  const provider = snapshot.providers.find(row => row.id === "mistral");
  assert.deepEqual(provider.models.slice(-5).map(row => row.upstream), models);
  assert.equal(cases.length, 29);
});

test("Mistral real Worker pricing, denials, fragmented responses and cancellation retire independently", { timeout: 120_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-mistral-worker-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleMistralOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    for (const row of cases) {
      const controller = new AbortController();
      const response = await fetch(origin + nativePath, { method: "POST", signal: controller.signal, headers: { authorization: "Bearer " + token(row.id), "content-type": "application/json" },
        body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: "synthetic Mistral fixture" }], stream: true, max_tokens: 128, ...(row.tier ? { service_tier: row.tier } : {}), ...(row.reasoning ? { reasoning_effort: row.reasoning === "minimal" ? "none" : "high" } : {}) }) });
      if (row.denied) {
        assert.ok(response.status >= 400, row.id);
        if (row.id === "tier2_standard") assert.equal((await response.json()).error.code, "service_tier_not_allowed");
        else if (row.id.startsWith("retired")) assert.equal((await response.json()).error.code, "pricing_required");
        else await response.text();
        continue;
      }
      assert.equal(response.status, 200, row.id);
      if (row.id === "cancel") {
        const reader = response.body.getReader(); assert.equal((await reader.read()).done, false);
        const originalRead = reader.read(); controller.abort(); await Promise.allSettled([originalRead, reader.closed]); reader.releaseLock();
      } else assert.match(await response.text(), /synthetic-answer/);
    }
    await verifyCallsAndUsage(mf, origin, false); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});

test("actual registered Mistral native SDK through Worker and SQLite", { skip: !source, timeout: 300_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-mistral-sdk-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleMistralOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    const fixture = join(temporary, "mistral-contract.test.ts"); await writeFile(fixture, assembledFixture, { flag: "wx", mode: 0o600 });
    let receipts = 0;
    const observed = new Proxy(t, { get(target, key, receiver) { if (key !== "diagnostic") return Reflect.get(target, key, receiver);
      return text => { receipts += text.split("\n").filter(line => line.trim() === "MISTRAL_CANCEL_RETIRED").length; t.diagnostic(text); };
    } });
    await runOpenClawConsumer(observed, { source, sourceHead, fixture: pathToFileURL(fixture), testPath: "extensions/mistral/worker-frozen-chat-contract.test.ts",
      env: { CLAWROUTER_CONTRACT_ORIGIN: origin, MISTRAL_API_KEY: "must-not-fallback", OPENAI_API_KEY: "must-not-fallback", NO_COLOR: "1" } });
    assert.equal(receipts, 1, "actual native cancellation and independent SDK cleanup receipt");
    await verifyCallsAndUsage(mf, origin, true); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});
