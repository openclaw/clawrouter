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
const phase = "frozen", models = ["deepseek-ai/DeepSeek-R1","deepseek-ai/DeepSeek-V3.1","openai/gpt-oss-120b"];
const cases = [
  {
    "id": "stream_0",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128
  },
  {
    "id": "simple_0",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128
  },
  {
    "id": "stream_1",
    "model": "deepseek-ai/DeepSeek-V3.1",
    "max": 128
  },
  {
    "id": "simple_1",
    "model": "deepseek-ai/DeepSeek-V3.1",
    "max": 128
  },
  {
    "id": "stream_2",
    "model": "openai/gpt-oss-120b",
    "max": 128
  },
  {
    "id": "simple_2",
    "model": "openai/gpt-oss-120b",
    "max": 128
  },
  {
    "id": "suffix_fastest",
    "model": "openai/gpt-oss-120b:fastest",
    "max": 128
  },
  {
    "id": "suffix_cheapest",
    "model": "openai/gpt-oss-120b:cheapest",
    "max": 128
  },
  {
    "id": "suffix_preferred",
    "model": "openai/gpt-oss-120b:preferred",
    "max": 128
  },
  {
    "id": "suffix_novita",
    "model": "openai/gpt-oss-120b:novita",
    "max": 128
  },
  {
    "id": "unpriced_0",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128,
    "denied": true
  },
  {
    "id": "unpriced_1",
    "model": "deepseek-ai/DeepSeek-V3.1",
    "max": 128,
    "denied": true
  },
  {
    "id": "unpriced_2",
    "model": "openai/gpt-oss-120b",
    "max": 128,
    "denied": true
  },
  {
    "id": "invalid",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128,
    "denied": true
  },
  {
    "id": "foreign",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128,
    "denied": true
  },
  {
    "id": "depleted",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128,
    "denied": true
  },
  {
    "id": "model_denied",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128,
    "denied": true
  },
  {
    "id": "error",
    "model": "deepseek-ai/DeepSeek-R1",
    "max": 128
  },
  {
    "id": "cancel",
    "model": "openai/gpt-oss-120b",
    "max": 128
  }
];
const charged = cases.filter(row => !row.denied), ownerId = id => "huggingface_" + id;
const token = id => id === "invalid" ? "clawrouter-live-huggingface_stream_0-invalid" : `clawrouter-live-huggingface_${id}-fixture-secret`;
const secret = id => "synthetic-huggingface-" + id;
const upstreamUrl = "https://router.huggingface.co/v1/chat/completions";
const nativePath = "/v1/native/huggingface/v1/chat/completions";
const canonicalModel = row => snapshot.providers.find(provider => provider.id === "huggingface").models.find(model => model.upstream === row.model)?.id ?? row.model;
const fixtureText = readFileSync(new URL("./fixtures/openclaw-huggingface-frozen-contract.test.ts", import.meta.url), "utf8");
const lifetimeFixture = ownedLifetime(fixtureText, "huggingface_cancel");
const { observerSource, observerCode, marker, assembledFixture, preserveFailures, retire } = lifetimeFixture;

const workerOutcomePins = {"proxy.ts": "8aba476b33f7d0ddeaf847a6ae84ce9426812b53a678bba39e73884fa74fab6a", "proxy-response.ts": "9b5d25e86057f50dd9c77dc299bf968c64063b0410a4498175cd1cdde6c562e5", "http-operation.ts": "b530ed9b485191e2752d91a6f6384456f1ab551c97fef08d44919f507b221683"};
const { bundleWorkerOutcome: bundleHuggingFaceOutcome } = createWorkerOutcomeFixture(workerOutcomePins);

function routerFixture() {
  return chatRouterSource({
    observerCode, cases, nativePath, upstreamUrl,
    provider: "huggingface", label: "HuggingFace", invalidToken: "clawrouter-live-huggingface_stream_0-invalid",
    fallbackKey: "HUGGINGFACE_API_TOKEN", fallbackValue: "must-not-router-fallback",
  });
}

function upstreamFixture() {
  return `${observerCode}
const lifetime = createLifetimeObserver(), bindings = createRequestBindings(), calls = [], owners = new Map();
for (const row of ${JSON.stringify(charged)}) bindings.expect("huggingface_" + row.id, "chat", ${JSON.stringify(upstreamUrl)}, "POST", "synthetic-huggingface-" + row.id);
async function serve(request, context, owner) {
  const body = await lifetime.invoke("request.json", request.json, request, [], owner);
  const id = owner.id.slice("huggingface_".length), call = { id, url: request.url, authorization: request.headers.get("authorization"), body, cancelled: false, expired: false };
  calls.push(call); owners.set(owner, call);
  const frame = value => "data: " + JSON.stringify(value) + "\\n\\n";
  const chunk = delta => ({ id: "synthetic_huggingface", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta, finish_reason: null }] });
  const first = frame(chunk({ role: "assistant", content: "synthetic-answer" }));
  const wire = first + (id === "error" ? frame({ error: { message: "synthetic-upstream-error", code: "server_error" } })
    : id === "cancel" ? "" : frame({ ...chunk({}), choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 500 }, completion_tokens: 100, total_tokens: 1100 } }) + "data: [DONE]\\n\\n");
${streamAndRetireSource("HuggingFace", ownerId("cancel"))}`;
}

async function setup(mf) {
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  for (const row of cases.filter(row => row.id !== "invalid")) {
    const id = ownerId(row.id);
    await kv.put("policies/" + id, JSON.stringify({ enabled: true, generation: "fixture", providers: [row.id === "foreign" ? "openai" : "huggingface"],
      models: [row.id === "model_denied" ? "huggingface/gpt-oss-120b-fastest" : canonicalModel(row)],
      grantRouting: { eligibleGrants: { huggingface: ["huggingface"] }, environmentFallback: false },
      tenantId: "fixture", monthlyBudgetMicros: row.id === "depleted" ? 0 : 10_000_000,
      budgetMode: "reserve", requestCostMicros: row.id.startsWith("unpriced_") ? null : 7, retainRequestContent: false }));
    await kv.put("credentials/" + id, JSON.stringify({ enabled: true, secretSha256: createHash("sha256").update("fixture-secret").digest("hex"), policyId: id, policyGeneration: "fixture" }));
  }
  await kv.put("connections/huggingface", JSON.stringify({ providerId: "huggingface", enabled: true, monthlyBudgetMicros: 100_000_000 }));
  const origin = String(await mf.ready).replace(/\/$/, "");
  assert.equal((await fetch(origin + "/fixture/grants")).status, 204);
  const response = await fetch(origin + "/v1/catalog", { headers: { authorization: "Bearer " + token("stream_0") } });
  assert.equal(response.status, 200); const catalog = await response.json(), provider = catalog.providers.find(row => row.id === "huggingface");
  assert.equal(catalog.scope.credentialId, ownerId("stream_0"));
  assert.deepEqual(provider.models.map(row => row.id), ["huggingface/deepseek-ai/DeepSeek-R1"]);
  assert.ok(provider.offers.some(row => row.modelId === "huggingface/deepseek-ai/DeepSeek-R1" && row.routeKind === "native" && row.eligible));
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
    assert.equal(call.body.service_tier, undefined);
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
    assert.doesNotMatch(JSON.stringify(call), /clawrouter-live-|must-not-/);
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
    const cost = row.denied ? 0 : 7;
    assert.equal(event.actual_cost_micros, cost, row.id); assert.equal(usage.budget.spentMicros, cost, row.id);
    if (!row.denied) {
      assert.equal(event.reserved_cost_micros, 7); assert.equal(event.provider, "huggingface"); assert.equal(event.model, canonicalModel(row));
      assert.equal(event.status, row.id === "error" ? "provider_error" : row.id === "cancel" ? "client_error" : "success");
      assert.equal(event.cost_basis, "policy_fixed");
      assert.deepEqual([event.input_tokens, event.output_tokens, event.total_tokens], incomplete ? [null, null, null] : [1000, 100, 1100]);
      if (!incomplete) assert.equal(event.cached_input_tokens, 500);
    } else assert.notEqual(event.status, "success");
    assert.doesNotMatch(JSON.stringify(event), /synthetic-tool-result|synthetic-huggingface|fixture-secret|must-not-/);
  }
}

testOwnedLifetime(phase + " HuggingFace", lifetimeFixture, {
  upstreamFixture, upstreamUrl, secret, deadline: /HuggingFace source deadline/,
  cancelBody: { model: models[2], messages: [], stream: true },
});

test(phase + " HuggingFace native assembly uses the exact owned observer and a unique pinned workflow row", () => {
  assert.ok(!assembledFixture.includes(marker)); assert.equal(assembledFixture.split(observerSource).length, 2);
  assert.doesNotThrow(() => stripTypeScriptTypes(assembledFixture));
  const workflow = parse(readFileSync(new URL("../.github/workflows/openclaw-contract.yml", import.meta.url), "utf8"));
  const rows = consumerRows;
  assert.equal(new Set(rows.map(row => row.consumer)).size, rows.length);
  assert.deepEqual(rows.filter(row => row.consumer === "huggingface-frozen"), [{ consumer: "huggingface-frozen", ref: sourceHead, test: "test/openclaw-huggingface-frozen.test.mjs" }]);
  assert.equal(workflow.jobs.consumer.strategy["max-parallel"], 4);
  const provider = snapshot.providers.find(row => row.id === "huggingface");
  assert.deepEqual(provider.models.map(row => row.upstream), ["openai/gpt-oss-120b:fastest", ...models]);
  assert.equal(provider.models[0].displayName, "GPT-OSS 120B (Fastest)");
  assert.ok(provider.models.every(row => row.pricing === null));
  assert.equal(cases.length, 19);
  assert.ok(assembledFixture.includes('assert.equal(process.env.CLAWROUTER_HUGGINGFACE_CONTRACT, "frozen")'));
  assert.ok(assembledFixture.includes('console.log("HUGGINGFACE_CANCEL_RETIRED frozen")'));
  const chat = provider.endpoints.find(row => row.id === "chat_completions");
  assert.equal(nativePath, "/v1/native/huggingface" + chat.path);
  assert.equal(upstreamUrl, provider.base_urls.default + chat.path);
});

test(phase + " HuggingFace fixture admits the actual registered single-provider catalog by reference", () => {
  const start = fixtureText.indexOf("function registeredHuggingFaceCatalog("), end = fixtureText.indexOf("async function start(", start);
  assert.ok(start >= 0 && end > start);
  const read = new Function("assert", stripTypeScriptTypes(fixtureText.slice(start, end)) + ";return registeredHuggingFaceCatalog;")(assert);
  const provider = { api: "openai-completions", models: [] };
  assert.equal(read({ provider }), provider);
  for (const value of [undefined, null, {}, { providers: { huggingface: provider } }, { provider: null }]) assert.throws(() => read(value));
});

test(phase + " HuggingFace real Worker pricing, denials, fragmented responses and cancellation retire independently", { timeout: 120_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-huggingface-worker-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleHuggingFaceOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    for (const row of cases) {
      const controller = new AbortController();
      const response = await fetch(origin + nativePath, { method: "POST", signal: controller.signal, headers: { authorization: "Bearer " + token(row.id), "content-type": "application/json" },
        body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: "synthetic HuggingFace fixture" }], stream: true, max_tokens: row.max }) });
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
      return text => { receipts += text.split("\n").filter(line => line.trim() === "HUGGINGFACE_CANCEL_RETIRED " + phase).length; t.diagnostic(text); };
    } });
    await invoke(observed, { source, sourceHead, fixture: pathToFileURL(fixture), testPath: "extensions/huggingface/worker-contract.test.ts",
      env: { CLAWROUTER_CONTRACT_ORIGIN: origin, CLAWROUTER_HUGGINGFACE_CONTRACT: phase, HUGGINGFACE_HUB_TOKEN: "must-not-hub-fallback", HF_TOKEN: "must-not-hf-fallback", OPENAI_API_KEY: "must-not-openai-fallback", NO_COLOR: "1" } });
    assert.equal(receipts, 1, "actual native cancellation and independent SDK cleanup receipt");
}

test(phase + " HuggingFace native runner binds its phase, credentials and exact cancellation receipt", async () => {
  const origin = "https://fixture.example";
  const invoke = lines => async (context, options) => {
    assert.equal(options.sourceHead, sourceHead);
    assert.equal(options.testPath, "extensions/huggingface/worker-contract.test.ts");
    assert.equal(options.env.CLAWROUTER_HUGGINGFACE_CONTRACT, phase);
    assert.equal(options.env.CLAWROUTER_CONTRACT_ORIGIN, origin);
    assert.equal(options.env.HUGGINGFACE_HUB_TOKEN, "must-not-hub-fallback");
    assert.equal(options.env.HF_TOKEN, "must-not-hf-fallback");
    assert.equal(options.env.HUGGINGFACE_API_TOKEN, undefined);
    assert.equal(options.env.MISTRAL_API_KEY, undefined);
    assert.equal(options.env.MINIMAX_API_KEY, undefined);
    assert.equal(options.env.OPENAI_API_KEY, "must-not-openai-fallback");
    for (const line of lines) context.diagnostic(line);
  };
  const receipt = "HUGGINGFACE_CANCEL_RETIRED " + phase;
  const foreign = "HUGGINGFACE_CANCEL_RETIRED foreign";
  await runNative({ diagnostic() {} }, "/synthetic/huggingface.test.ts", origin, invoke([foreign, receipt]));
  for (const lines of [[], [foreign], ["MISTRAL_CANCEL_RETIRED"], [receipt, receipt]])
    await assert.rejects(runNative({ diagnostic() {} }, "/synthetic/huggingface.test.ts", origin, invoke(lines)));
});

test(phase + " actual registered HuggingFace native SDK through Worker and SQLite", { skip: !source, timeout: 300_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-huggingface-sdk-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleHuggingFaceOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    const fixture = join(temporary, "huggingface-contract.test.ts"); await writeFile(fixture, assembledFixture, { flag: "wx", mode: 0o600 });
    await runNative(t, fixture, origin);
    await verifyCallsAndUsage(mf, origin, true); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});
