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
const phase = "vision", models = ["deepseek-v4-pro", "deepseek-v4-flash", "deepseek-flash", "deepseek-v4-flash-vision-exp"];
const cases = [
  {
    "id": "stream_0",
    "model": "deepseek-v4-pro",
    "max": 128
  },
  {
    "id": "simple_0",
    "model": "deepseek-v4-pro",
    "max": 128
  },
  {
    "id": "stream_1",
    "model": "deepseek-v4-flash",
    "max": 128
  },
  {
    "id": "simple_1",
    "model": "deepseek-v4-flash",
    "max": 128
  },
  {
    "id": "stream_2",
    "model": "deepseek-flash",
    "max": 128
  },
  {
    "id": "simple_2",
    "model": "deepseek-flash",
    "max": 128
  },
  {
    "id": "stream_3",
    "model": "deepseek-v4-flash-vision-exp",
    "max": 128
  },
  {
    "id": "simple_3",
    "model": "deepseek-v4-flash-vision-exp",
    "max": 128
  },
  {
    "id": "effort_off",
    "model": "deepseek-v4-flash",
    "max": 128,
    "effort": "off"
  },
  {
    "id": "effort_low",
    "model": "deepseek-v4-flash",
    "max": 128,
    "effort": "low"
  },
  {
    "id": "effort_high",
    "model": "deepseek-v4-flash",
    "max": 128,
    "effort": "high"
  },
  {
    "id": "effort_max",
    "model": "deepseek-v4-flash",
    "max": 128,
    "effort": "max"
  },
  {
    "id": "effort_xhigh",
    "model": "deepseek-v4-flash",
    "max": 128,
    "effort": "xhigh"
  },
  {
    "id": "image_0",
    "model": "deepseek-v4-flash",
    "max": 128,
    "image": true
  },
  {
    "id": "image_1",
    "model": "deepseek-flash",
    "max": 128,
    "image": true
  },
  {
    "id": "image_2",
    "model": "deepseek-v4-flash-vision-exp",
    "max": 128,
    "image": true
  },
  {
    "id": "unpriced",
    "model": "deepseek-unknown",
    "max": 128,
    "denied": true
  },
  {
    "id": "invalid",
    "model": "deepseek-v4-pro",
    "max": 128,
    "denied": true
  },
  {
    "id": "foreign",
    "model": "deepseek-v4-pro",
    "max": 128,
    "denied": true
  },
  {
    "id": "depleted",
    "model": "deepseek-v4-pro",
    "max": 128,
    "denied": true
  },
  {
    "id": "model_denied",
    "model": "deepseek-v4-pro",
    "max": 128,
    "denied": true
  },
  {
    "id": "error",
    "model": "deepseek-v4-flash",
    "max": 128
  },
  {
    "id": "cancel",
    "model": "deepseek-v4-flash",
    "max": 128
  }
];
const charged = cases.filter(row => !row.denied), ownerId = id => "deepseek_" + id;
const token = id => id === "invalid" ? "clawrouter-live-deepseek_stream_0-invalid" : `clawrouter-live-deepseek_${id}-fixture-secret`;
const secret = id => "synthetic-deepseek-" + id;
const upstreamUrl = "https://api.deepseek.com/chat/completions";
const nativePath = "/v1/native/deepseek/chat/completions";
const canonicalModel = row => snapshot.providers.find(provider => provider.id === "deepseek").models.find(model => model.upstream === row.model)?.id ?? row.model;
const fixtureText = readFileSync(new URL("./fixtures/openclaw-deepseek-vision-contract.test.ts", import.meta.url), "utf8");
const lifetimeFixture = ownedLifetime(fixtureText, "deepseek_cancel");
const { observerSource, observerCode, marker, assembledFixture, preserveFailures, retire } = lifetimeFixture;

const workerOutcomePins = {"proxy.ts": "5212ac486eaa4625ca41b345b347ded27646d0500d418623e5f4e3765a223389", "proxy-response.ts": "fc8a86550eaef2a2abc7fbb89b33dc8b158bdbd10aceafe87f356d8583ff42a8", "http-operation.ts": "b530ed9b485191e2752d91a6f6384456f1ab551c97fef08d44919f507b221683"};
const { bundleWorkerOutcome: bundleDeepSeekVisionOutcome } = createWorkerOutcomeFixture(workerOutcomePins);

function routerFixture() {
  return chatRouterSource({
    observerCode, cases, nativePath, upstreamUrl,
    provider: "deepseek", label: "DeepSeekVision", invalidToken: "clawrouter-live-deepseek_stream_0-invalid",
    fallbackKey: "DEEPSEEK_API_KEY", fallbackValue: "must-not-router-fallback",
  });
}

function upstreamFixture() {
  return `${observerCode}
const lifetime = createLifetimeObserver(), bindings = createRequestBindings(), calls = [], owners = new Map();
for (const row of ${JSON.stringify(charged)}) bindings.expect("deepseek_" + row.id, "chat", ${JSON.stringify(upstreamUrl)}, "POST", "synthetic-deepseek-" + row.id);
async function serve(request, context, owner) {
  const body = await lifetime.invoke("request.json", request.json, request, [], owner);
  const id = owner.id.slice("deepseek_".length), call = { id, url: request.url, authorization: request.headers.get("authorization"), body, cancelled: false, expired: false };
  calls.push(call); owners.set(owner, call);
  const frame = value => "data: " + JSON.stringify(value) + "\\n\\n";
  const chunk = delta => ({ id: "synthetic_deepseek", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta, finish_reason: null }] });
  const first = frame(chunk({ role: "assistant", content: "synthetic-answer" }));
  const wire = first + (id === "error" ? frame({ error: { message: "synthetic-upstream-error", code: "server_error" } })
    : id === "cancel" ? "" : frame({ ...chunk({}), choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 500 }, completion_tokens: 100, total_tokens: 1100 } }) + "data: [DONE]\\n\\n");
${streamAndRetireSource("DeepSeekVision", ownerId("cancel"))}`;
}

async function setup(mf) {
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  for (const row of cases.filter(row => row.id !== "invalid")) {
    const id = ownerId(row.id);
    await kv.put("policies/" + id, JSON.stringify({ enabled: true, generation: "fixture", providers: [row.id === "foreign" ? "openai" : "deepseek"],
      models: [row.id === "model_denied" ? "deepseek/unselected" : canonicalModel(row)],
      grantRouting: { eligibleGrants: { deepseek: ["deepseek"] }, environmentFallback: false },
      tenantId: "fixture", monthlyBudgetMicros: row.id === "depleted" ? 0 : 10_000_000,
      budgetMode: "reserve", requestCostMicros: null, retainRequestContent: false }));
    await kv.put("credentials/" + id, JSON.stringify({ enabled: true, secretSha256: createHash("sha256").update("fixture-secret").digest("hex"), policyId: id, policyGeneration: "fixture" }));
  }
  await kv.put("connections/deepseek", JSON.stringify({ providerId: "deepseek", enabled: true, monthlyBudgetMicros: 100_000_000 }));
  const origin = String(await mf.ready).replace(/\/$/, "");
  assert.equal((await fetch(origin + "/fixture/grants")).status, 204);
  const response = await fetch(origin + "/v1/catalog", { headers: { authorization: "Bearer " + token("stream_0") } });
  assert.equal(response.status, 200); const catalog = await response.json(), provider = catalog.providers.find(row => row.id === "deepseek");
  assert.equal(catalog.scope.credentialId, ownerId("stream_0"));
  assert.deepEqual(provider.models.map(row => row.id), ["deepseek/deepseek-v4-pro"]);
  assert.ok(provider.offers.some(row => row.modelId === "deepseek/deepseek-v4-pro" && row.routeKind === "native" && row.eligible));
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
    for (const key of ["top_p", "output_config"]) assert.equal(call.body[key], undefined, key);
    if (native) {
      assert.ok(call.body.messages.some(message => ["system", "developer"].includes(message.role) && message.content === "Synthetic instructions"));
      const tool = call.body.messages.find(message => message.role === "tool"), prior = call.body.messages.find(message => message.tool_calls?.length);
      assert.equal(tool?.tool_call_id, "callfixture"); assert.equal(prior.tool_calls[0].id, tool.tool_call_id);
      assert.equal(tool.content, "synthetic-tool-result"); assert.equal(call.body.tools[0].function.name, "lookup");
      const disabled = row.effort === "off";
      assert.deepEqual(call.body.thinking, { type: disabled ? "disabled" : "enabled" });
      assert.equal(call.body.reasoning_effort, disabled ? undefined : ["max", "xhigh"].includes(row.effort) ? "max" : "high");
      assert.equal(call.body.temperature, disabled ? 0.2 : undefined);
      assert.equal(prior.reasoning_content, disabled ? undefined : "synthetic reasoning replay");
      const images = call.body.messages.flatMap(message => Array.isArray(message.content) ? message.content.filter(part => part.type === "image_url").map(part => part.image_url.url) : []);
      assert.deepEqual(images, row.image ? ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII="] : []);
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
    const cost = row.denied ? 0 : incomplete ? event.reserved_cost_micros : row.model === "deepseek-v4-pro" ? 1078 : 273;
    assert.equal(event.actual_cost_micros, cost, row.id); assert.equal(usage.budget.spentMicros, cost, row.id);
    if (!row.denied) {
      assert.ok(event.reserved_cost_micros > 0); assert.equal(event.provider, "deepseek"); assert.equal(event.model, canonicalModel(row));
      assert.equal(event.status, row.id === "error" ? "provider_error" : row.id === "cancel" ? "client_error" : "success");
      assert.equal(event.cost_basis, incomplete ? "manifest_reservation" : "manifest_rate_upper_bound");
      if (row.image) assert.equal(event.reserved_cost_micros, 314727);
      assert.deepEqual([event.input_tokens, event.output_tokens, event.total_tokens], incomplete ? [null, null, null] : [1000, 100, 1100]);
      if (!incomplete) assert.equal(event.cached_input_tokens, 500);
    } else assert.notEqual(event.status, "success");
    assert.doesNotMatch(JSON.stringify(event), /synthetic-tool-result|synthetic-deepseek|fixture-secret|must-not-/);
  }
}

testOwnedLifetime(phase + " DeepSeekVision", lifetimeFixture, {
  upstreamFixture, upstreamUrl, secret, deadline: /DeepSeekVision source deadline/,
  cancelBody: { model: models[2], messages: [], stream: true },
});

test(phase + " DeepSeekVision native assembly uses the exact owned observer and a unique pinned workflow row", () => {
  assert.ok(!assembledFixture.includes(marker)); assert.equal(assembledFixture.split(observerSource).length, 2);
  assert.doesNotThrow(() => stripTypeScriptTypes(assembledFixture));
  const workflow = parse(readFileSync(new URL("../.github/workflows/openclaw-contract.yml", import.meta.url), "utf8"));
  const rows = consumerRows;
  assert.equal(new Set(rows.map(row => row.consumer)).size, rows.length);
  assert.deepEqual(rows.filter(row => row.consumer === "deepseek-vision"), [{ consumer: "deepseek-vision", ref: sourceHead, test: "test/openclaw-deepseek-vision.test.mjs" }]);
  assert.equal(workflow.jobs.consumer.strategy["max-parallel"], 4);
  const provider = snapshot.providers.find(row => row.id === "deepseek");
  assert.deepEqual(provider.models.map(row => row.upstream), models);
  assert.equal(provider.models[0].displayName, "DeepSeek V4 Pro");
  for (const row of provider.models) assert.deepEqual(row.nativeCapabilities.endpoints.chat_completions.input, row.upstream === models[0] ? ["text"] : ["text", "image"]);
  assert.equal(cases.length, 23);
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=", "base64");
  assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(image.subarray(12, 16).toString(), "IHDR");
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1, 1]);
  const fixtureCases = JSON.parse(fixtureText.match(/const cases = (\[[^\n]+\]);/)[1]);
  assert.deepEqual(fixtureCases, cases, "every native case has the same outer ownership and accounting row");
  assert.ok(assembledFixture.includes('assert.equal(process.env.CLAWROUTER_DEEPSEEK_CONTRACT, "vision")'));
  assert.ok(assembledFixture.includes('console.log("DEEPSEEK_CANCEL_RETIRED vision")'));
  const chat = provider.endpoints.find(row => row.id === "chat_completions");
  assert.equal(nativePath, "/v1/native/deepseek" + chat.path);
  assert.equal(upstreamUrl, provider.base_urls.default + chat.path);
});

test(phase + " DeepSeekVision fixture admits the actual registered single-provider catalog by reference", () => {
  const start = fixtureText.indexOf("function registeredDeepSeekVisionCatalog("), end = fixtureText.indexOf("async function start(", start);
  assert.ok(start >= 0 && end > start);
  const read = new Function("assert", stripTypeScriptTypes(fixtureText.slice(start, end)) + ";return registeredDeepSeekVisionCatalog;")(assert);
  const provider = { api: "openai-completions", models: [] };
  assert.equal(read({ provider }), provider);
  for (const value of [undefined, null, {}, { providers: { deepseek: provider } }, { provider: null }]) assert.throws(() => read(value));
});

test(phase + " DeepSeekVision real Worker pricing, denials, fragmented responses and cancellation retire independently", { timeout: 120_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-deepseek-worker-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleDeepSeekVisionOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    for (const row of cases) {
      const controller = new AbortController();
      const response = await fetch(origin + nativePath, { method: "POST", signal: controller.signal, headers: { authorization: "Bearer " + token(row.id), "content-type": "application/json" },
        body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: row.image ? [{ type: "text", text: "synthetic" }, { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=" } }] : "synthetic DeepSeekVision fixture" }], stream: true, max_tokens: row.max }) });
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
      return text => { receipts += text.split("\n").filter(line => line.trim() === "DEEPSEEK_CANCEL_RETIRED " + phase).length; t.diagnostic(text); };
    } });
    await invoke(observed, { source, sourceHead, fixture: pathToFileURL(fixture), testPath: "extensions/deepseek/worker-contract.test.ts",
      env: { CLAWROUTER_CONTRACT_ORIGIN: origin, CLAWROUTER_DEEPSEEK_CONTRACT: phase, DEEPSEEK_API_KEY: "must-not-sdk-fallback", OPENAI_API_KEY: "must-not-openai-fallback", NO_COLOR: "1" } });
    assert.equal(receipts, 1, "actual native cancellation and independent SDK cleanup receipt");
}

test(phase + " DeepSeekVision native runner binds its phase, credentials and exact cancellation receipt", async () => {
  const origin = "https://fixture.example";
  const invoke = lines => async (context, options) => {
    assert.equal(options.sourceHead, sourceHead);
    assert.equal(options.testPath, "extensions/deepseek/worker-contract.test.ts");
    assert.equal(options.env.CLAWROUTER_DEEPSEEK_CONTRACT, phase);
    assert.equal(options.env.CLAWROUTER_CONTRACT_ORIGIN, origin);
    assert.equal(options.env.DEEPSEEK_API_KEY, "must-not-sdk-fallback");
    assert.equal(options.env.MISTRAL_API_KEY, undefined);
    assert.equal(options.env.MINIMAX_API_KEY, undefined);
    assert.equal(options.env.OPENAI_API_KEY, "must-not-openai-fallback");
    for (const line of lines) context.diagnostic(line);
  };
  const receipt = "DEEPSEEK_CANCEL_RETIRED " + phase;
  const foreign = "DEEPSEEK_CANCEL_RETIRED foreign";
  await runNative({ diagnostic() {} }, "/synthetic/deepseek.test.ts", origin, invoke([foreign, receipt]));
  for (const lines of [[], [foreign], ["MISTRAL_CANCEL_RETIRED"], [receipt, receipt]])
    await assert.rejects(runNative({ diagnostic() {} }, "/synthetic/deepseek.test.ts", origin, invoke(lines)));
});

test(phase + " actual registered DeepSeekVision native SDK through Worker and SQLite", { skip: !source, timeout: 300_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-deepseek-sdk-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleDeepSeekVisionOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    const fixture = join(temporary, "deepseek-contract.test.ts"); await writeFile(fixture, assembledFixture, { flag: "wx", mode: 0o600 });
    await runNative(t, fixture, origin);
    await verifyCallsAndUsage(mf, origin, true); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});
