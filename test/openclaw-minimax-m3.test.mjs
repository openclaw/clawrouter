import consumerRows from "../scripts/openclaw-consumers.json" with { type: "json" };
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire, stripTypeScriptTypes } from "node:module";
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
for (const phase of ["m3", "flash"]) {
const flash = phase === "flash", models = [flash ? "MiniMax-M3.1-Flash" : "MiniMax-M3"];
const efforts = ["low", "medium", "high", "xhigh", "max"];
const cases = [
  ...["stream", "simple", "image", "observed", "error", "cancel"].map(id => ({ id, model: models[0], image: id === "image", max: flash && id === "image" ? 16 : 128 })),
  ...(flash ? [...efforts.map(reasoning => ({ id: "effort_" + reasoning, model: models[0], max: 128, reasoning })),
    ...["xhigh", "max"].map(reasoning => ({ id: "raw_" + reasoning, model: models[0], max: 128, reasoning: "high" }))] : []),
  ...(flash ? ["invalid", "foreign", "budget", "model_denied"] : ["invalid", "foreign", "unpriced", "provider_budget", "model_denied"]).map(id => ({ id, model: models[0], max: 128, denied: true })),
];
const charged = cases.filter(row => !row.denied), ownerId = id => "minimax_" + id;
const token = id => id === "invalid" ? "clawrouter-live-minimax_stream-invalid" : `clawrouter-live-minimax_${id}-fixture-secret`;
const secret = id => "synthetic-minimax-" + id;
const upstreamUrl = "https://api.minimax.io/v1/chat/completions";
const nativePath = "/v1/native/minimax/v1/chat/completions";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=";
const fixtureText = readFileSync(new URL("./fixtures/openclaw-minimax-m3-contract.test.ts", import.meta.url), "utf8");
const lifetimeFixture = ownedLifetime(fixtureText, "minimax_cancel");
const { observerSource, observerCode, marker, assembledFixture, preserveFailures, retire } = lifetimeFixture;

const workerOutcomePins = {"proxy.ts": "5212ac486eaa4625ca41b345b347ded27646d0500d418623e5f4e3765a223389", "proxy-response.ts": "9a7eceeff1fb5786fdf890edd041eeb64722b2daaeb68ed4b13f9dfe7cc87904", "http-operation.ts": "b530ed9b485191e2752d91a6f6384456f1ab551c97fef08d44919f507b221683"};
function workerOutcomeOverlay(text, name = "proxy-response.ts") {
  assert.equal(createHash("sha256").update(text).digest("hex"), workerOutcomePins[name]);
  const edit = (before, after, count = 1) => { assert.equal(text.split(before).length, count + 1, before); text = text.replaceAll(before, after); };
  assert.equal(name, "proxy-response.ts");
  // MiniMax bypasses ordinaryCompletion. Bind the ORIGINAL fetched reader
  // acquired by SSE sniffing and retain its identity through the replay owner.
  edit('  const reader = response.body!.getReader();',
    '  const reader = response.body!.getReader();\n  qianfanOutcome.current.bind(operation, response, reader);');
  edit('replayResponse(response, reader, chunks, done)', 'replayResponse(response, reader, chunks, done, operation)', 3);
  edit('chunks: Uint8Array[], readerDone: boolean): Response {',
    'chunks: Uint8Array[], readerDone: boolean, operation: HttpOperation): Response {');
  edit('        next = await owner.read(() => reader.read());',
    '        qianfanOutcome.current.readStart(operation, reader);\n        next = await owner.read(() => reader.read());\n        qianfanOutcome.current.readDone(operation, reader);');
  edit('      } catch (error) { if (!canceled) await end(true, error); return; }',
    '      } catch (error) { qianfanOutcome.current.failure(operation, reader, error); if (!canceled) await end(true, error); return; }');
  edit('    resolve({ ...inspection, delivery,', '    qianfanOutcome.current.inspection(operation, inspection, delivery);\n    resolve({ ...inspection, delivery,');
  edit('    cancel(reason) { return finish("canceled", reason); },',
    '    cancel(reason) { const prior = qianfanOutcome.current.downstreamStart(operation, reason); try { return finish("canceled", reason); } finally { qianfanOutcome.current.downstreamEnd(operation, prior); } },');
  return 'import { qianfanOutcome } from "qianfan-outcome-witness";\n' + text;
}
async function bundleMiniMaxOutcome(contents) {
  const require = createRequire(import.meta.resolve("wrangler/package.json")), { build } = require("esbuild");
  const bundle = await build({ stdin: { contents, resolveDir: process.cwd(), sourcefile: "qianfan-fixture.ts", loader: "ts" },
    write: false, bundle: true, format: "esm", platform: "browser", target: "es2022", logLevel: "silent",
    plugins: [{ name: "qianfan-first-outcome", setup(build) {
      build.onResolve({ filter: /^qianfan-outcome-witness$/ }, () => ({ path: "witness", namespace: "qianfan" }));
      build.onLoad({ filter: /.*/, namespace: "qianfan" }, () => ({ contents: "export const qianfanOutcome = { current: undefined };", loader: "js" }));
      build.onLoad({ filter: /[/\\]worker[/\\](?:proxy|proxy-response|http-operation)\.ts$/ }, args => {
        const name = args.path.split(/[/\\]/).at(-1), source = readFileSync(args.path, "utf8");
        assert.equal(createHash("sha256").update(source).digest("hex"), workerOutcomePins[name]);
        return { contents: name === "proxy-response.ts" ? workerOutcomeOverlay(source, name) : source, loader: "ts" };
      });
    } }],
  });
  return bundle.outputFiles[0].text;
}

function routerFixture() {
  return chatRouterSource({
    observerCode, cases, nativePath, upstreamUrl,
    provider: "minimax", label: "MiniMax", invalidToken: "clawrouter-live-minimax_stream-invalid",
    fallbackKey: "MINIMAX_API_KEY", fallbackValue: "must-not-fallback",
  });
}

function upstreamFixture() {
  return `${observerCode}
const lifetime = createLifetimeObserver(), bindings = createRequestBindings(), calls = [], owners = new Map();
for (const row of ${JSON.stringify(charged)}) bindings.expect("minimax_" + row.id, "chat", ${JSON.stringify(upstreamUrl)}, "POST", "synthetic-minimax-" + row.id);
async function serve(request, context, owner) {
  const body = await lifetime.invoke("request.json", request.json, request, [], owner);
  const id = owner.id.slice("minimax_".length), call = { id, url: request.url, authorization: request.headers.get("authorization"), body, cancelled: false, expired: false };
  calls.push(call); owners.set(owner, call);
  const frame = value => "data: " + JSON.stringify(value) + "\\n\\n";
  const chunk = delta => ({ id: "synthetic_minimax", object: "chat.completion.chunk", model: body.model, choices: [{ index: 0, delta, finish_reason: null }] });
  const reasoning = false;
  const first = frame(chunk({ role: "assistant", content: reasoning ? [{ type: "thinking", thinking: [{ type: "text", text: "synthetic-reasoning" }] }, { type: "text", text: "synthetic-answer" }] : "synthetic-answer" }));

  const wire = first + (id === "error" ? frame({ error: { message: "synthetic-upstream-error", code: "server_error" } })
    : id === "cancel" ? "" : frame({ ...chunk({}), choices: [{ index: 0, delta: {}, finish_reason: "stop" }], ${flash ? "usage: { prompt_tokens: 11, prompt_tokens_details: { cached_tokens: 4 }, completion_tokens: 3, total_tokens: 14 }" : "...(id === \"observed\" ? { usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 } } : {})"} }) + "data: [DONE]\\n\\n");
${streamAndRetireSource("MiniMax", ownerId("cancel"))}`;
}

async function setup(mf) {
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  for (const row of cases.filter(row => row.id !== "invalid")) {
    const id = ownerId(row.id);
    await kv.put(`policies/${id}`, JSON.stringify({ enabled: true, generation: "fixture", providers: [row.id === "foreign" ? "openai" : "minimax"],
      models: ["minimax/" + (row.id === "model_denied" ? "MiniMax-M2.7" : row.model)],
      grantRouting: { eligibleGrants: { minimax: ["minimax"] }, environmentFallback: false },
      tenantId: "fixture", monthlyBudgetMicros: row.id === "provider_budget" ? null : row.id === "budget" ? 0 : flash ? 2_000_000 : 100,
      budgetMode: "reserve", requestCostMicros: flash || ["unpriced", "provider_budget"].includes(row.id) ? null : 7, retainRequestContent: false }));
    await kv.put(`credentials/${id}`, JSON.stringify({ enabled: true, secretSha256: createHash("sha256").update("fixture-secret").digest("hex"), policyId: id, policyGeneration: "fixture" }));
  }
  await kv.put("connections/minimax", JSON.stringify({ providerId: "minimax", enabled: true, monthlyBudgetMicros: flash ? 20_000_000 : 100 }));
  const origin = String(await mf.ready).replace(/\/$/, "");
  assert.equal((await fetch(origin + "/fixture/grants")).status, 204);
  const response = await fetch(origin + "/v1/catalog", { headers: { authorization: "Bearer " + token("stream") } });
  assert.equal(response.status, 200); const catalog = await response.json(), provider = catalog.providers.find(row => row.id === "minimax");
  assert.equal(catalog.scope.credentialId, ownerId("stream"));
  assert.deepEqual(provider.models.map(row => row.id), ["minimax/" + models[0]]);
  assert.ok(provider.offers.some(row => row.modelId === "minimax/" + models[0] && row.routeKind === "native" && row.eligible));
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
    assert.equal(call.body.reasoning_effort, row.reasoning);
    for (const key of ["temperature", "top_p", "service_tier", "thinking", "output_config"]) assert.equal(call.body[key], undefined, key);
    if (native) {
      assert.ok(call.body.messages.some(message => ["system", "developer"].includes(message.role) && message.content === "Synthetic instructions"));
      const tool = call.body.messages.find(message => message.role === "tool"), prior = call.body.messages.find(message => message.tool_calls?.length);
      assert.equal(tool?.tool_call_id, "callfixture"); assert.equal(prior.tool_calls[0].id, tool.tool_call_id);
      assert.equal(tool.content, "synthetic-tool-result"); assert.equal(call.body.tools[0].function.name, "lookup");
      assert.ok(call.body.messages.every(message => message.reasoning_content === undefined));
      const images = call.body.messages.flatMap(message => Array.isArray(message.content) ? message.content.filter(part => part.type === "image_url").map(part => part.image_url.url) : []);
      assert.deepEqual(images, row.image ? ["data:image/png;base64," + png] : []);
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
    const incomplete = ["error", "cancel"].includes(row.id);
    const cost = row.denied ? 0 : flash ? incomplete ? event.reserved_cost_micros : 3 : 7;
    assert.equal(event.actual_cost_micros, cost, row.id);
    if (row.id === "provider_budget") {
      assert.equal(usage.budget.configured, false); assert.equal(usage.budget.ledger, "unmetered");
      for (const key of ["limitMicros", "spentMicros", "remainingMicros"]) assert.equal(usage.budget[key], null);
    } else assert.equal(usage.budget.spentMicros, cost, row.id);
    if (!row.denied) {
      assert.ok(cost > 0); assert.equal(event.provider, "minimax"); assert.equal(event.model, "minimax/" + row.model);
      assert.equal(event.status, row.id === "error" ? "provider_error" : row.id === "cancel" ? "client_error" : "success");
      assert.equal(event.cost_basis, flash ? incomplete ? "manifest_reservation" : "manifest_pricing" : "policy_fixed");
      assert.deepEqual([event.input_tokens, event.output_tokens, event.total_tokens], incomplete || !flash && row.id !== "observed" ? [null, null, null] : flash ? [11, 3, 14] : [4, 3, 7]);
      if (flash && !incomplete) assert.equal(event.cached_input_tokens, 4);
      if (flash && row.image) assert.equal(event.reserved_cost_micros, 150010);
    } else assert.notEqual(event.status, "success");
    assert.doesNotMatch(JSON.stringify(event), /synthetic-tool-result|synthetic-minimax|fixture-secret|must-not-fallback/);
  }
}

testOwnedLifetime(phase + " MiniMax", lifetimeFixture, {
  upstreamFixture, upstreamUrl, secret, deadline: /MiniMax source deadline/,
  cancelBody: { model: models[0], messages: [], stream: true },
});

test(phase + " MiniMax native assembly uses the exact owned observer and a unique pinned workflow row", () => {
  assert.ok(!assembledFixture.includes(marker)); assert.equal(assembledFixture.split(observerSource).length, 2);
  assert.doesNotThrow(() => stripTypeScriptTypes(assembledFixture));
  const workflow = parse(readFileSync(new URL("../.github/workflows/openclaw-contract.yml", import.meta.url), "utf8"));
  const rows = consumerRows;
  assert.equal(new Set(rows.map(row => row.consumer)).size, rows.length);
  assert.deepEqual(rows.filter(row => row.consumer === "minimax-m3"), [{ consumer: "minimax-m3", ref: sourceHead, test: "test/openclaw-minimax-m3.test.mjs" }]);
  assert.equal(workflow.jobs.consumer.strategy["max-parallel"], 4);
  const provider = snapshot.providers.find(row => row.id === "minimax");
  assert.deepEqual(provider.models.filter(row => row.capabilities.includes("llm.chat")).map(row => row.upstream), ["MiniMax-M2.7", "MiniMax-M3", "MiniMax-M2.7-highspeed", "MiniMax-M3.1-Flash", "MiniMax-M4"]);
  assert.equal(cases.length, flash ? 17 : 11);
});

test(phase + " MiniMax real Worker pricing, denials, fragmented responses and cancellation retire independently", { timeout: 120_000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-minimax-worker-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleMiniMaxOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    for (const row of cases) {
      const controller = new AbortController();
      const response = await fetch(origin + nativePath, { method: "POST", signal: controller.signal, headers: { authorization: "Bearer " + token(row.id), "content-type": "application/json" },
        body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: row.image ? [{ type: "text", text: "synthetic MiniMax fixture" }, { type: "image_url", image_url: { url: "data:image/png;base64," + png } }] : "synthetic MiniMax fixture" }], stream: true, max_completion_tokens: row.max, ...(row.reasoning ? { reasoning_effort: row.reasoning } : {}) }) });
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
      return text => { receipts += text.split("\n").filter(line => line.trim() === "MINIMAX_CANCEL_RETIRED " + phase).length; t.diagnostic(text); };
    } });
    await invoke(observed, { source, sourceHead, fixture: pathToFileURL(fixture), testPath: "extensions/minimax/worker-contract.test.ts",
      env: { CLAWROUTER_CONTRACT_ORIGIN: origin, CLAWROUTER_MINIMAX_PHASE: phase, MINIMAX_API_KEY: "must-not-fallback", OPENAI_API_KEY: "must-not-fallback", NO_COLOR: "1" } });
    assert.equal(receipts, 1, "actual native cancellation and independent SDK cleanup receipt");
}

test(phase + " MiniMax native runner binds its phase, credentials and exact cancellation receipt", async () => {
  const origin = "https://fixture.example";
  const invoke = lines => async (context, options) => {
    assert.equal(options.sourceHead, sourceHead);
    assert.equal(options.testPath, "extensions/minimax/worker-contract.test.ts");
    assert.equal(options.env.CLAWROUTER_MINIMAX_PHASE, phase);
    assert.equal(options.env.CLAWROUTER_CONTRACT_ORIGIN, origin);
    assert.equal(options.env.MINIMAX_API_KEY, "must-not-fallback");
    assert.equal(options.env.MISTRAL_API_KEY, undefined);
    assert.equal(options.env.OPENAI_API_KEY, "must-not-fallback");
    for (const line of lines) context.diagnostic(line);
  };
  const receipt = "MINIMAX_CANCEL_RETIRED " + phase;
  const foreign = "MINIMAX_CANCEL_RETIRED " + (flash ? "m3" : "flash");
  await runNative({ diagnostic() {} }, "/synthetic/minimax.test.ts", origin, invoke([foreign, receipt]));
  for (const lines of [[], [foreign], ["MISTRAL_CANCEL_RETIRED"], [receipt, receipt]])
    await assert.rejects(runNative({ diagnostic() {} }, "/synthetic/minimax.test.ts", origin, invoke(lines)));
});

test(phase + " actual registered MiniMax native SDK through Worker and SQLite", { skip: !source, timeout: 300_000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), "clawrouter-minimax-sdk-")); let mf, accepted = false;
  await preserveFailures(async () => {
    mf = await startBundledWorkerdFixture(temporary, await bundleMiniMaxOutcome(routerFixture()), upstreamFixture()); const origin = await setup(mf);
    const fixture = join(temporary, "minimax-contract.test.ts"); await writeFile(fixture, assembledFixture, { flag: "wx", mode: 0o600 });
    await runNative(t, fixture, origin);
    await verifyCallsAndUsage(mf, origin, true); accepted = true;
  }, [() => mf && retire(mf, accepted), () => mf?.dispose(), () => rm(temporary, { recursive: true, force: true })]);
});

}
