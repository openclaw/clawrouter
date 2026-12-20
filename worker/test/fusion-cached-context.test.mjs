import assert from "node:assert/strict";
import test from "node:test";
import { buildAggregatorBody, buildFusionReservationProposals, normalizeFusionConfig, prepareFusionAccounting } from "../fusion.ts";
import { admitAccountingJson } from "../json-body.ts";
import { perRequestAuthority } from "./typescript-setup.mjs";
import { fixture } from "./http-continuation-fixture.mjs";

const original = () => ({
  model: "clawrouter/fusion", stream: true, max_tokens: 123,
  messages: [
    { role: "system", content: "Follow the original requirements." },
    { role: "developer", content: "Use the requested output format." },
    { role: "user", content: [{ type: "text", text: "Inspect the input." }, { type: "image_url", image_url: { url: "https://example.com/fixture.png" } }] },
    { role: "assistant", content: null, tool_calls: [{ id: "call_fixture", type: "function", function: { name: "inspect", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "call_fixture", content: "Fixture result." },
  ],
  tools: [{ type: "function", function: { name: "inspect", parameters: { type: "object" } } }],
  tool_choice: "auto", response_format: { type: "json_object" },
});
const proposals = [{ model: "fixture/one", content: "First draft." }, { model: "fixture/two", content: "Second draft." }];
const configured = value => normalizeFusionConfig({ adviserModels: proposals.map(row => row.model), aggregatorModel: "fixture/final", ...value });

test("cached context is opt-in, bounded, and preserved by profile round trips", () => {
  assert.deepEqual(configured({}).cachedContextProviders, []);
  const opted = configured({ cachedContextProviders: ["openai", "openai", "local-openai"] });
  assert.deepEqual(opted.cachedContextProviders, ["openai", "local-openai"]);
  assert.deepEqual(normalizeFusionConfig(JSON.parse(JSON.stringify(opted))), opted);
  const { cachedContextProviders: _ignored, ...legacy } = opted;
  assert.deepEqual(normalizeFusionConfig(legacy).cachedContextProviders, []);
  for (const value of ["openai", true, ["OpenAI"], ["openai/model"], [""], [7], Array(9).fill("openai")]) {
    assert.throws(() => configured({ cachedContextProviders: value }), /cached context providers/);
  }
});

test("listed selected provider appends only the Fusion instruction and preserves the full request", () => {
  const body = original(), before = structuredClone(body);
  const config = configured({ cachedContextProviders: ["openai"] });
  const assembled = buildAggregatorBody(body, config, proposals, "openai");
  assert.deepEqual(assembled.messages.slice(0, -1), body.messages);
  assert.equal(assembled.messages.at(-1).role, "system");
  assert.match(assembled.messages.at(-1).content, /First draft/);
  assert.match(assembled.messages.at(-1).content, /Second draft/);
  assert.deepEqual({ ...assembled, model: body.model, messages: body.messages }, body);
  assert.deepEqual(body, before);
});

test("unlisted or unresolved providers keep the legacy instruction position", () => {
  const body = original(), config = configured({ cachedContextProviders: ["openai"] });
  for (const provider of [undefined, "fixture", "openrouter", "local-openai"]) {
    const assembled = buildAggregatorBody(body, config, proposals, provider);
    assert.equal(assembled.messages[1].role, "system");
    assert.match(assembled.messages[1].content, /First draft/);
    assert.deepEqual([assembled.messages[0], ...assembled.messages.slice(2)], body.messages);
  }
  const disabled = buildAggregatorBody(body, configured({}), proposals, "openai");
  assert.deepEqual(disabled, buildAggregatorBody(body, config, proposals));
});

test("no-proposal and invalid-message fallbacks retain their original payload", () => {
  const config = configured({ cachedContextProviders: ["openai"] });
  for (const body of [original(), { model: "clawrouter/fusion", messages: null, tools: [] }]) {
    assert.deepEqual(buildAggregatorBody(body, config, [], "openai"), { ...body, model: config.aggregatorModel });
  }
  const body = { model: "clawrouter/fusion", messages: null };
  assert.deepEqual(buildAggregatorBody(body, config, proposals, "openai"), { ...body, model: config.aggregatorModel });
});

test("the immutable accounting route controls placement and retains every prospective subset bound", () => {
  const body = original(), config = configured({ cachedContextProviders: ["openai"], maxProposalChars: 256 });
  const route = { provider: "openai", endpoint: "chat_completions", upstream: "final", renames: [{ from: "max_tokens", to: "max_completion_tokens" }] };
  const admitted = [];
  const certificate = prepareFusionAccounting(body, config, route, view => admitted.push(admitAccountingJson(view, "archive").bytes));
  assert.equal(admitted.length, 8);
  config.cachedContextProviders.length = 0; route.provider = "changed";
  assert.equal(Object.isFrozen(certificate.config.cachedContextProviders), true);
  const maximum = buildFusionReservationProposals(certificate.config);
  for (let mask = 0; mask < 4; mask++) {
    const selected = maximum.filter((_, index) => mask & 1 << index);
    const assembled = certificate.assemble(selected);
    assert.deepEqual(selected.length ? assembled.messages.slice(0, -1) : assembled.messages, body.messages);
    const actual = { ...assembled, model: "final", max_completion_tokens: assembled.max_tokens };
    delete actual.max_tokens;
    assert.doesNotThrow(() => certificate.assertRoute(assembled, actual, "openai", "chat_completions", "final"));
    assert.ok(admitAccountingJson(actual, "archive").bytes <= Math.max(...admitted));
  }
});

for (const singleSystem of [false, true]) for (const enabled of [false, true]) test(`live Fusion dispatch (single-system=${singleSystem}) ${enabled ? "appends" : "prepends"} the instruction and settles both calls`, async t => {
  perRequestAuthority();
  const f = await fixture(t, false, { limit: 1_000_000, fixedCost: 7 });
  f.values.set("config/fusion", {
    enabled: true, adviserModels: ["openai/gpt-4.1-mini"], aggregatorModel: "openai/gpt-4.1-mini",
    cachedContextProviders: enabled ? ["openai"] : [],
    singleSystemProviders: singleSystem ? ["openai"] : [],
  });
  f.response = (_request, index) => Response.json({
    choices: [{ finish_reason: "stop", message: { content: index === 1 ? "fixture adviser draft" : '{"answer":"fixture final"}' } }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });
  const messages = [{ role: "system", content: "original system" }, { role: "user", content: "original question" }];
  const response = await f.request({ model: "clawrouter/fusion", input: undefined, messages,
    response_format: { type: "json_object" }, max_tokens: 32 }, {}, "/v1/chat/completions");
  assert.equal(response.status, 200);
  await f.consume(response);
  assert.equal(f.sent.length, 2);
  const final = f.sent[1].body, position = enabled ? final.messages.length - 1 : 1;
  assert.match(final.messages[position].content, /fixture adviser draft/);
  assert.equal(final.messages[position].role, singleSystem ? "user" : "system");
  if (singleSystem) {
    assert.equal(f.sent[0].body.messages.filter(m => m.role === "system").length, 1);
    assert.match(f.sent[0].body.messages[0].content, /original system/);
  }
  assert.deepEqual(final.messages.filter((_message, index) => index !== position), messages);
  assert.deepEqual(final.response_format, { type: "json_object" });
  assert.equal(f.events.length, 2);
  assert.ok(f.events.every(event => event.status === "success" && event.actual_cost_micros === 7));
  assert.deepEqual(new Set(f.events.map(event => event.compound_request_stage)), new Set(["fusion_adviser", "fusion_synthesizer"]));
});
