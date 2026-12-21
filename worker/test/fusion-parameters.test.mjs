import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { providerById } from "../provider-catalog.ts";
import { normalizeFusionConfig } from "../fusion.ts";
import { sha256Hex } from "../utils.ts";
const { default: worker } = await import("../index.ts");

for (const reason of ["length", "content_filter"]) for (const keepGoodAdviser of [false, true]) {
  test(`Fusion omits ${reason} advice and accounts for every call (good adviser=${keepGoodAdviser})`, async t => {
    const advisers = ["local/rejected", ...(keepGoodAdviser ? ["local/complete"] : [])];
    const f = await fixture("openai/gpt-4.1-mini", advisers), sent = [];
    t.mock.method(globalThis, "fetch", async (_url, init) => {
      const body = JSON.parse(init.body); sent.push(body);
      const rejected = body.model === "rejected";
      return Response.json({ choices: [{ finish_reason: rejected ? reason : "stop",
        message: { content: rejected ? "discarded draft" : "complete draft" } }],
        usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } });
    });
    const response = await f.call({});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-clawrouter-fusion"), keepGoodAdviser ? "advisers" : "aggregator-only");
    assert.equal(response.headers.get("x-clawrouter-fusion-adviser-count"), String(Number(keepGoodAdviser)));
    assert.equal(response.headers.get("x-clawrouter-fusion-failed-count"), "1");
    await response.text(); await f.drain();
    assert.equal(sent.length, advisers.length + 1);
    const synthesizer = sent.find(body => body.model === "gpt-4.1-mini");
    assert.doesNotMatch(JSON.stringify(synthesizer.messages), /discarded draft/);
    if (keepGoodAdviser) assert.match(JSON.stringify(synthesizer.messages), /complete draft/);
    const adviserEvents = f.events.filter(event => event.compound_request_stage === "fusion_adviser");
    assert.equal(adviserEvents.length, advisers.length);
    assert.ok(adviserEvents.every(event => event.input_tokens === 7 && event.output_tokens === 3 && event.total_tokens === 10));
    assert.equal(f.events.filter(event => event.compound_request_stage === "fusion_synthesizer").length, 1);
  });
}

test("per-request example priorities change only adviser inputs", async t => {
  const endpoint = "/v1/chat/completions", header = "x-clawrouter-fusion-examples";
  const f = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  const solo = await fixture("openai/gpt-4.1-mini", [], "single");
  const system = { role: "system", content: "Translate into French." };
  const task = { role: "user", content: "Close the door." };
  const pair = label => [{ role: "user", content: label.repeat(8000) }, { role: "assistant", content: label.repeat(8000) }];
  const a = pair("a"), b = pair("b"), messages = [system, ...a, ...b, task];
  const request = { model: "clawrouter/fusion", messages };
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    assert.equal(new Headers(init.headers).has(header), false);
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "a complete translation" } }],
      usage: { prompt_tokens: 7, completion_tokens: 3 } });
  });
  for (const [runner, priority, examples] of [[solo, "0,1", null], [f, "recent", b], [f, "0,1", a]]) {
    const before = sent.length;
    const response = await runner.callRaw(endpoint, request, { [header]: priority });
    assert.equal(response.status, 200);
    await response.text();
    await runner.drain();
    assert.equal(sent.length - before, examples ? 2 : 1);
    if (examples) {
      assert.deepEqual(sent[before].messages.slice(1), [system, ...examples, task]);
      const advice = sent.at(-1).messages.filter(m => m.content.includes("BEGIN ADVISER"));
      assert.equal(advice.length, 1);
      assert.deepEqual(sent.at(-1).messages.filter(m => !advice.includes(m)), sent[0].messages);
    } else assert.deepEqual(sent[0].messages, messages);
  }
  const long = { ...request, messages: [system, { ...task, content: "z".repeat(24000) }] };
  const direct = await f.callRaw(endpoint, long, { [header]: "recent" });
  assert.equal(direct.status, 200);
  assert.equal(direct.headers.get("x-clawrouter-fusion"), "aggregator-only");
  await direct.text();
  await f.drain();
  assert.deepEqual(sent.at(-1).messages, long.messages);
  assert.equal(f.events.at(-1).compound_request_size, 1);
  const charged = f.ledgerCalls.length;
  for (const [priority, input] of [["1,1", request], ["recent", { ...request, messages: [task] }], ["0", long]]) {
    const response = await f.callRaw(endpoint, input, { [header]: priority });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "fusion_history_invalid");
  }
  assert.equal(sent.length, 6);
  assert.equal(f.ledgerCalls.length, charged);
});

test("draft reviewers see the full conversation and the writer receives their evidence", async t => {
  const path = "/v1/chat/completions", header = "x-clawrouter-fusion-review";
  const panel = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  const solo = await fixture("openai/gpt-4.1-mini", [], "single");
  const messages = [{ role: "system", content: "Use the supplied schedule." },
    { role: "user", content: "Pickup is Tuesday. Summarize it." },
    { role: "assistant", content: "Pickup is Monday." },
    { role: "user", content: "Return the corrected notice only." }];
  const sent = [];
  let refused = false;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    assert.equal(new Headers(init.headers).has(header), false);
    const body = JSON.parse(init.body);
    sent.push(body);
    const critic = body.model === "fixture";
    const message = critic && refused ? { content: null, refusal: "no review" }
      : { content: critic ? "The supplied schedule specifies Tuesday." : "Pickup is Tuesday." };
    return Response.json({ choices: [{ finish_reason: "stop", message }], usage: { prompt_tokens: 9, completion_tokens: 4 } },
      { headers: { [header]: "upstream-value" } });
  });
  const input = { model: "clawrouter/fusion", messages, response_format: { type: "text" } };
  for (const [runner, accepted] of [[panel, true], [panel, false], [solo, false]]) {
    refused = !accepted;
    const start = sent.length, eventStart = runner.events.length;
    const response = await runner.callRaw(path, input, { [header]: "draft" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get(header), runner === panel ? "draft" : null);
    assert.equal(response.headers.get("x-clawrouter-fusion-adviser-count"), String(Number(accepted)));
    assert.equal((await response.json()).choices[0].message.content, "Pickup is Tuesday.");
    await runner.drain();
    assert.equal(sent.length - start, runner === panel ? 2 : 1);
    assert.equal(runner.events.length - eventStart, sent.length - start);
    if (runner === panel) {
      assert.match(sent[start].messages[0].content, /Review the last assistant draft/);
      assert.deepEqual(sent[start].messages.slice(1), messages);
    }
    const writer = sent.at(-1);
    assert.deepEqual(writer.response_format, input.response_format);
    const notes = writer.messages.filter(m => m.content.includes("BEGIN ADVISER"));
    assert.equal(notes.length, Number(accepted));
    if (accepted) assert.match(notes[0].content, /supplied schedule specifies Tuesday/);
    assert.deepEqual(writer.messages.filter(m => !notes.includes(m)), messages);
  }
  const long = { ...input, messages: [...messages.slice(0, 2), { role: "assistant", content: "x".repeat(24001) }, messages[3]] };
  const before = sent.length;
  const fallback = await panel.callRaw(path, long, { [header]: "draft" });
  assert.equal(fallback.status, 200);
  assert.equal(fallback.headers.get("x-clawrouter-fusion"), "aggregator-only");
  await fallback.text(); await panel.drain();
  assert.equal(sent.length, before + 1);
  assert.deepEqual(sent.at(-1).messages, long.messages);
  const charged = panel.ledgerCalls.length;
  for (const [value, body, extra] of [["draft", { ...input, messages: messages.slice(-2) }, {}],
    ["draft", input, { "x-clawrouter-fusion-examples": "recent" }], ["other", input, {}]]) {
    const bad = await panel.callRaw(path, body, { [header]: value, ...extra });
    assert.equal(bad.status, 400);
  }
  assert.equal(sent.length, before + 1);
  assert.equal(panel.ledgerCalls.length, charged);
});

test("single Fusion dispatches only the final model with one-call accounting", async (t) => {
  const f = await fixture("openai/gpt-4.1-mini", ["retired/unregistered"], "single");
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "fixture answer" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  const response = await f.call({ temperature: 0.7 });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-clawrouter-fusion-strategy"), "single");
  assert.equal(response.headers.get("x-clawrouter-fusion-adviser-count"), "0");
  assert.match(response.headers.get("access-control-expose-headers"), /x-clawrouter-fusion-strategy/);
  await response.text(); await f.drain();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].model, "gpt-4.1-mini");
  assert.equal(sent[0].temperature, 0.7);
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].compound_request_size, 1);
  assert.equal(f.events[0].compound_request_stage, "fusion_synthesizer");
});

test("Fusion gives the adviser both parallel results and delivers the original tools to the synthesizer", async t => {
  const f = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  const messages = [
    { role: "user", content: "Compare both reports." },
    { role: "assistant", content: null, tool_calls: ["east", "west"].map(id => ({
      id, type: "function", function: { name: "read_report", arguments: JSON.stringify({ id }) },
    })) },
    ...["west", "east"].map(id => ({ role: "tool", tool_call_id: id, content: id + "x".repeat(24_000) + id })),
  ];
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "comparison" } }],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } });
  });
  const response = await f.call({ messages });
  assert.equal(response.status, 200);
  await response.text();
  await f.drain();
  assert.equal(sent.length, 2);
  const [, task, west, east] = sent[0].messages;
  assert.deepEqual(task, messages[0]);
  assert.match(west.content, /^\[Tool result\]\nwest.*west$/s);
  assert.match(east.content, /^\[Tool result\]\neast.*east$/s);
  assert.ok(task.content.length + west.content.length + east.content.length <= 24_000);
  assert.deepEqual(sent[1].messages.slice(-messages.length), messages);
  assert.equal(f.events.length, 2);
});

test("Fusion binds anonymous tool readings to subjects from the current request", async t => {
  const f = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  const messages = [
    { role: "user", content: "Compare Lisbon and Denver." },
    { role: "assistant", content: null, tool_calls: ["Lisbon", "Denver"].map((city, i) => ({
      id: "opaque-" + i, type: "function", function: { name: "read_temperature",
        arguments: JSON.stringify({ city, source: "unmentioned-option" }) },
    })) },
    { role: "tool", tool_call_id: "opaque-1", content: "18" },
    { role: "tool", tool_call_id: "opaque-0", content: "22" },
  ];
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "ok" } }],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } });
  });
  const response = await f.call({ messages });
  assert.equal(response.status, 200);
  await response.text(); await f.drain();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].messages.slice(1), [messages[0],
    { role: "user", content: '[Tool result for "Denver"]\n18' },
    { role: "user", content: '[Tool result for "Lisbon"]\n22' },
  ]);
  assert.deepEqual(sent[1].messages.slice(-messages.length), messages);
  assert.equal(f.events.length, 2);
});

test("Fusion skips text advisers when the conversation has no nonblank text", async (t) => {
  const f = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "fixture answer" } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  const cases = [[], [{ role: "user", content: " \n\t" }], [{ role: "user", content: [
    { type: "text", text: " " }, { type: "image_url", image_url: { url: "https://images.example/fixture.png" } },
  ] }], ...["system", "developer"].map(role => [
    { role, content: "Describe the supplied image." },
    { role: "user", content: [{ type: "image_url", image_url: { url: "https://images.example/fixture.png" } }] },
  ])];
  cases.push([
    { role: "user", content: "Summarize the April timetable." },
    { role: "assistant", content: "April runs on weekdays." },
    { role: "user", content: [{ type: "image_url", image_url: { url: "https://images.example/may.png" } }] },
  ]);
  for (const messages of cases) {
    const before = sent.length;
    const response = await f.call({ messages });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-clawrouter-fusion"), "aggregator-only");
    assert.equal(response.headers.get("x-clawrouter-fusion-strategy"), "ensemble");
    assert.equal(response.headers.get("x-clawrouter-fusion-adviser-count"), "0");
    assert.equal(response.headers.get("x-clawrouter-fusion-failed-count"), "0");
    await response.text(); await f.drain();
    assert.equal(sent.length, before + 1);
    assert.deepEqual(sent.at(-1).messages, messages);
  }
  assert.equal(f.events.length, cases.length);
  assert.ok(f.events.every(event => event.compound_request_size === 1
    && event.compound_request_stage === "fusion_synthesizer"));
});

test("Fusion rejects a nonstandard access program before reserving or dispatching", async (t) => {
  const f = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  const upstream = t.mock.method(globalThis, "fetch", async () => { throw new Error("must not dispatch"); });
  const response = await f.call({ access_programs: { cyber: "daybreak_blue" } });
  assert.equal(response.status, 400);
  const { error } = await response.json();
  assert.equal(error.code, "model_parameter_unsupported");
  assert.match(error.message, /access_programs/);
  assert.equal(upstream.mock.callCount(), 0);
  assert.deepEqual(f.ledgerCalls, []);
});

// Explicit descriptors isolate the constructor proof from catalog generation.
// The compiler suite separately qualifies the committed manifest and snapshot.
function parameterFacts(t) {
  const openai = providerById("openai");
  for (const id of ["gpt-6-astra", "gpt-5.4", "gpt-4.1-mini"]) {
    const model = openai.models.find((candidate) => candidate.id === `openai/${id}`);
    const original = model.requestParameters;
    model.requestParameters = { chat_completions: {
      sources: ["https://provider.example/models"], checkedAt: "2026-09-23",
      ...(id === "gpt-5.4" ? { defaultReasoningEffort: "none" } : {}),
      temperature: id === "gpt-6-astra" ? "unsupported" : id === "gpt-5.4" ? "requires_reasoning_none" : "supported",
      toolCalling: id === "gpt-6-astra" ? "unsupported" : id === "gpt-5.4" ? "requires_reasoning_none" : "supported",
    } };
    t.after(() => { if (original) model.requestParameters = original; else delete model.requestParameters; });
  }
}

test("Fusion rejects known synthesizer conflicts before reservation or adviser dispatch", async (t) => {
  parameterFacts(t);
  const f = await fixture("openai/gpt-6-astra", ["local/fixture"]);
  let upstream = 0;
  t.mock.method(globalThis, "fetch", async () => { upstream++; throw new Error("must not dispatch"); });
  for (const input of [{ temperature: 0.2 }, { temperature: null }, { tools: [{ type: "function", function: { name: "lookup" } }] }]) {
    const response = await f.call({ ...input });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "model_parameter_unsupported");
    await f.drain();
  }
  assert.equal(upstream, 0);
  assert.deepEqual(f.ledgerCalls, []);
  assert.equal(f.events.length, 3);
  assert.ok(f.events.every((event) => event.compound_request_stage === "fusion_synthesizer" && event.compound_request_size === 1 && event.actual_cost_micros === 0));
});

test("Astra and opaque local advisers omit speculative sampling and reasoning", async (t) => {
  parameterFacts(t);
  const f = await fixture("openai/gpt-4.1-mini", ["openai/gpt-6-astra", "local/fixture"]);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "fixture answer" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  const response = await f.call({ temperature: 0.8 });
  assert.equal(response.status, 200);
  await response.text(); await f.drain();
  assert.equal(sent.length, 3);
  for (const adviser of sent.slice(0, 2)) {
    assert.equal(adviser.temperature, undefined);
    assert.equal(adviser.reasoning_effort, undefined);
  }
  assert.equal(sent.at(-1).temperature, 0.8);
  assert.equal(sent.at(-1).model, "gpt-4.1-mini");
});

test("GPT-5.4 preserves explicit none and sampling, and rejects high before fanout", async (t) => {
  parameterFacts(t);
  const f = await fixture("openai/gpt-5.4", ["openai/gpt-4.1-mini"]), sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "fixture answer" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  for (const input of [{ temperature: 0.7 }, { temperature: 0.7, reasoning_effort: "none" }]) {
    const response = await f.call(input);
    assert.equal(response.status, 200);
    await response.text(); await f.drain();
    assert.equal(sent.at(-2).temperature, 0.2);
    assert.equal(sent.at(-1).temperature, 0.7);
    assert.equal(sent.at(-1).reasoning_effort, input.reasoning_effort);
  }
  const before = f.ledgerCalls.length;
  const denied = await f.call({ temperature: 0.7, reasoning_effort: "high" });
  assert.equal(denied.status, 400);
  await denied.text(); await f.drain();
  assert.equal(sent.length, 4);
  assert.equal(f.ledgerCalls.length, before);
});

test("direct public, native and manifest requests keep explicit unsupported fields", async (t) => {
  parameterFacts(t);
  const f = await fixture("openai/gpt-6-astra", ["local/fixture"]), sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  const body = { model: "openai/gpt-6-astra", messages: [], temperature: 0.7, logprobs: false, tools: [], reasoning_effort: null };
  for (const [path, input] of [["/v1/chat/completions", body], ["/v1/native/openai/v1/chat/completions", body], ["/v1/proxy/openai/chat_completions", { body }]]) {
    const response = await f.callRaw(path, input);
    assert.equal(response.status, 200);
    await response.text(); await f.drain();
    assert.deepEqual(sent.at(-1), { ...body, model: "gpt-6-astra", service_tier: "default" });
  }
});

test("compiled OpenAI parameter facts govern the actual Fusion handler", async (t) => {
  const openai = providerById("openai"), sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "fixture answer" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  const tools = [{ type: "function", function: { name: "lookup" } }];
  for (const [id, conflict, accepted, adviserTemperature] of [
    ["gpt-6-astra", { temperature: 0.2 }, {}, undefined],
    ["gpt-5.4", { temperature: 0.2, reasoning_effort: "high" }, { temperature: 0.2, reasoning_effort: "none" }, 0.2],
    ...["gpt-5.5", "gpt-5.6", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna"].map((id) => [id, { tools }, { tools, reasoning_effort: "none" }, undefined]),
    ["gpt-4.1-mini", null, { temperature: 0.6 }, 0.2],
  ]) {
    const modelId = `openai/${id}`;
    assert.ok(openai.models.find(({ id }) => id === modelId)?.requestParameters?.chat_completions, `${id} requires compiled facts`);
    const f = await fixture(modelId, ["openai/gpt-4.1-mini"]);
    if (conflict) {
      const before = sent.length, response = await f.call(conflict);
      assert.equal(response.status, 400, id);
      assert.equal((await response.json()).error.code, "model_parameter_unsupported");
      await f.drain();
      assert.equal(sent.length, before, id);
      assert.deepEqual(f.ledgerCalls, [], id);
    }
    const response = await f.call(accepted);
    assert.equal(response.status, 200, id);
    await response.text(); await f.drain();
    assert.equal(sent.at(-1).model, id);
    for (const [field, value] of Object.entries(accepted)) assert.deepEqual(sent.at(-1)[field], value, `${id}:${field}`);

    const adviser = await fixture("openai/gpt-4.1-mini", [modelId]);
    const advised = await adviser.call({});
    assert.equal(advised.status, 200, id);
    await advised.text(); await adviser.drain();
    assert.equal(sent.at(-2).model, id);
    assert.equal(sent.at(-2).temperature, adviserTemperature, id);
    assert.equal(sent.at(-2).reasoning_effort, undefined, id);
  }
});

test("a stopped Fireworks model in stored Fusion config disables dispatch before reservation", async t => {
  const stopped = "fireworks/gpt-oss-120b", active = "openai/gpt-4.1-mini";
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream request"); });
  for (const [aggregator, adviser] of [[stopped, active], [active, stopped]]) {
    const f = await fixture(aggregator, [adviser]);
    const response = await f.call({});
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "fusion_disabled");
    await f.drain();
    assert.deepEqual(f.ledgerCalls, []);
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("Fireworks passthrough rejects the stopped short ID before dispatch", async t => {
  const f = await fixture("openai/gpt-4.1-mini", [], "single");
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream request"); });
  const body = { model: "gpt-oss-120b", messages: [] };
  for (const [path, input] of [["/v1/proxy/fireworks/chat_completions", { body }],
    ["/v1/native/fireworks/v1/chat/completions", body]]) {
    const response = await f.callRaw(path, input);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "model_capability_unsupported");
  }
  await f.drain();
  assert.equal(upstream.mock.callCount(), 0);
  assert.deepEqual(f.ledgerCalls, []);
});

const hostedModels = [
  ["groq", "gpt-oss-120b", "openai/gpt-oss-120b", ["low", "medium", "high"]],
  ["fireworks", "glm-5.2", "accounts/fireworks/models/glm-5p2", ["none", "low", "medium", "high", "xhigh", "max"]],
];

test("compiled hosted synthesizer conflicts stop before reservation and adviser fanout", async (t) => {
  let upstream = 0;
  t.mock.method(globalThis, "fetch", async () => { upstream++; throw new Error("must not dispatch"); });
  for (const [provider, id] of hostedModels) {
    const modelId = `${provider}/${id}`, f = await fixture(modelId, ["openai/gpt-4.1-mini"]);
    const conflicts = [
      ...["minimal", "ultra", "adaptive", ...(id === "gpt-oss-120b" ? ["none", "xhigh", "max"] : [])].map((reasoning_effort) => ({ reasoning_effort })),
      ...(provider === "groq" ? [{ logprobs: true }, { logprobs: false }, { logprobs: null }, { top_logprobs: 0 }, { top_logprobs: null }] : []),
    ];
    for (const body of conflicts) {
      const response = await f.call(body);
      assert.equal(response.status, 400, `${modelId}:${JSON.stringify(body)}`);
      assert.equal((await response.json()).error.code, "model_parameter_unsupported");
      await f.drain();
    }
    assert.deepEqual(f.ledgerCalls, [], modelId);
    assert.equal(f.events.length, conflicts.length, modelId);
    assert.ok(f.events.every((event) => event.compound_request_stage === "fusion_synthesizer" && event.actual_cost_micros === 0));
  }
  assert.equal(upstream, 0);
});

test("compiled hosted contracts preserve accepted aliases and unqualified values at dispatch", async (t) => {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "fixture answer" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  for (const [provider, id, upstream, efforts] of hostedModels) {
    // The fixture's explicit fixed-zero tariff admits the unpriced Fireworks
    // GPT-OSS entry without inventing a model price or proving upstream acceptance.
    const f = await fixture(`${provider}/${id}`, ["openai/gpt-4.1-mini"]);
    for (const body of [{}, ...efforts.map((reasoning_effort) => ({ reasoning_effort })), ...[null, false, 2048].map((reasoning_effort) => ({ reasoning_effort, temperature: 0.7, top_p: 0.9, tools: [] }))]) {
      const before = sent.length, response = await f.call(body);
      assert.equal(response.status, 200, `${provider}/${id}:${JSON.stringify(body)}`);
      await response.text(); await f.drain();
      assert.equal(sent.length, before + 2);
      assert.equal(sent.at(-1).model, upstream);
      assert.equal(Object.hasOwn(sent.at(-1), "reasoning_effort"), Object.hasOwn(body, "reasoning_effort"));
      for (const [field, value] of Object.entries(body)) assert.deepEqual(sent.at(-1)[field], value);
    }
    const adviser = await fixture("openai/gpt-4.1-mini", [`${provider}/${id}`]);
    const response = await adviser.call({});
    assert.equal(response.status, 200);
    await response.text(); await adviser.drain();
    assert.equal(sent.at(-2).model, upstream);
    assert.equal(sent.at(-2).temperature, undefined);
    assert.equal(sent.at(-2).reasoning_effort, undefined);
  }
});

test("hosted parameter facts leave public, native, manifest and opaque passthrough unchanged", async (t) => {
  const sent = [], f = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  for (const [provider, id, upstream] of [...hostedModels, ["groq", "fixture-opaque", "fixture-opaque"], ["fireworks", "fixture-opaque", "fixture-opaque"]]) {
    const fields = { messages: [], reasoning_effort: "ultra", temperature: 0.7, logprobs: false, top_logprobs: 0, tools: [] };
    const publicBody = { ...fields, model: `${provider}/${id}` };
    for (const [path, body] of [
      ["/v1/chat/completions", publicBody],
      [`/v1/native/${provider}/v1/chat/completions`, { ...fields, model: upstream }],
      [`/v1/proxy/${provider}/chat_completions`, { body: publicBody }],
    ]) {
      const response = await f.callRaw(path, body);
      assert.equal(response.status, 200, `${provider}/${id}:${path}`);
      await response.text(); await f.drain();
      assert.deepEqual(sent.at(-1), { ...fields, model: upstream });
    }
  }
});

async function fixture(aggregatorModel, adviserModels, strategy = "ensemble") {
  const pending = [], events = [], ledgerCalls = [], secret = "fixture-fusion-secret";
  const config = normalizeFusionConfig({ enabled: true, aggregatorModel, adviserModels, strategy, maxProposalChars: 256 });
  const policy = { enabled: true, generation: "g1", providers: [], tenantId: "default", monthlyBudgetMicros: 1_000_000, requestCostMicros: 0, retainRequestContent: false };
  const credential = { enabled: true, secretSha256: await sha256Hex(secret), policyId: "fixture", policyGeneration: "g1" };
  const env = {
    OPENAI_API_KEY: "fixture-upstream-key", GROQ_API_KEY: "fixture-groq-key", FIREWORKS_API_KEY: "fixture-fireworks-key", LOCAL_OPENAI_BASE_URL: "https://local-provider.example",
    POLICY_KV: { get: async (key) => key === "config/fusion" ? config : Array.isArray(key) ? new Map(key.map((item) => [item, null])) : null },
    USAGE_QUEUE: { send: async (event) => { events.push(event); } },
    BUDGET_LEDGER: { idFromName: (name) => name, get: () => ({ fetch: async (url) => {
      const path = new URL(url).pathname; ledgerCalls.push(path);
      return Response.json(path === "/reserve" ? { allowed: true } : path === "/dispatch" ? { dispatched: true } : { settled: true });
    } }) },
    ACCESS_CONTROL: { idFromName: (name) => name, get: () => ({ fetch: async (url, init) => {
      const path = new URL(url).pathname;
      if (path === "/admission/resolve") return Response.json({ credential: { credentialId: "fixture", credential }, policy: { policyId: "fixture", policy }, owner: null, connections: JSON.parse(init.body).providers.map(({ id }) => ({ providerId: id, enabled: true, monthlyBudgetMicros: null })), pools: Object.fromEntries(JSON.parse(init.body).providers.map(({ id }) => [id, { keys: [], states: {} }])) });
      if (path === "/credentials/resolve") return Response.json({ initialized: true, credentials: [{ credentialId: "fixture", credential }], missingCredentialIds: [] });
      if (path === "/policies/resolve") return Response.json({ initialized: true, policies: [{ policyId: "fixture", policy }], missingPolicyIds: [] });
      if (path === "/connections/resolve") return Response.json({ initialized: true, connections: JSON.parse(init.body).providerIds.map((providerId) => ({ providerId, enabled: true, monthlyBudgetMicros: null })), missingProviderIds: [] });
      if (path === "/grant-pools/resolve") return Response.json({ keys: [], states: {} });
      throw new Error(`unexpected authority call ${path}`);
    } }) },
  };
  const callRaw = (path, body, headers = {}) => worker.fetch(new Request(`https://router.example${path}`, {
    method: "POST", headers: { authorization: `Bearer clawrouter-live-fixture-${secret}`, "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  }), env, { waitUntil: (promise) => pending.push(promise) });
  return { events, ledgerCalls, callRaw, call: (body) => callRaw("/v1/chat/completions", { model: "clawrouter/fusion", messages: [{ role: "user", content: "fixture input" }], ...body }),
    async drain() { while (pending.length) await Promise.all(pending.splice(0)); },
  };
}

test("draft reviewers receive observed tool text while the writer keeps the original calls", async t => {
  const f = await fixture("openai/gpt-4.1-mini", ["local/fixture"]);
  const messages = [{ role: "user", content: "Confirm the pickup day." },
    { role: "assistant", content: null, tool_calls: [{ id: "call_42", type: "function",
      function: { name: "calendar", arguments: '{"customer":"private-id"}' } }] },
    { role: "tool", tool_call_id: "call_42", content: "Pickup: Tuesday." },
    { role: "assistant", content: "Pickup is Monday." },
    { role: "user", content: "Check and correct the draft." }];
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "Tuesday." } }],
      usage: { prompt_tokens: 8, completion_tokens: 2 } });
  });
  const headers = { "x-clawrouter-fusion-review": "draft" };
  const tools = [{ type: "function", function: { name: "calendar", parameters: { type: "object" } } }];
  const body = { model: "clawrouter/fusion", messages, tools };
  const path = "/v1/chat/completions";
  const response = await f.callRaw(path, body, headers);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-clawrouter-fusion-adviser-count"), "1");
  await response.text(); await f.drain();
  assert.equal(sent.length, 2);
  assert.equal(sent[0].tools, undefined);
  assert.deepEqual(sent[0].messages.slice(1), [messages[0], { role: "user", content: "[Tool result]\nPickup: Tuesday." }, ...messages.slice(-2)]);
  assert.deepEqual(sent[1].tools, tools);
  assert.deepEqual(sent[1].messages.filter(m => !m.content?.includes("BEGIN ADVISER")), messages);
  const scopedHeaders = { "x-clawrouter-fusion-review": "draft-text" };
  const supplied = [...messages.slice(0, -1), { role: "user", content: "Check against the published notice: pickup Tuesday." }];
  const large = supplied.map(m => m.role === "tool" ? { ...m, content: "x".repeat(24001) } : m);
  const scoped = await f.callRaw(path, { ...body, messages: large }, scopedHeaders);
  assert.equal(scoped.status, 200);
  assert.equal(scoped.headers.get("x-clawrouter-fusion-review"), "draft-text");
  assert.equal(scoped.headers.get("x-clawrouter-fusion-adviser-count"), "1");
  await scoped.text(); await f.drain();
  assert.equal(sent.length, 4);
  assert.match(sent[2].messages[0].content, /Earlier tool observations are omitted/);
  assert.deepEqual(sent[2].messages.slice(1), [large[0], ...large.slice(-2)]);
  assert.deepEqual(sent[3].messages.filter(m => !m.content?.includes("BEGIN ADVISER")), large);
  const charges = f.ledgerCalls.length;
  for (const h of [headers, scopedHeaders]) {
    const invalid = await f.callRaw(path, { ...body, messages: messages.filter(m => m.role !== "tool") }, h);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "fusion_history_invalid");
  }
  assert.equal(sent.length, 4);
  assert.equal(f.ledgerCalls.length, charges);
});
