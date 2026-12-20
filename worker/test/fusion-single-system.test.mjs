import assert from "node:assert/strict";
import test from "node:test";
import { buildAdviserBody, buildAggregatorBody, normalizeFusionConfig, prepareAdviserBody, prepareFusionAccounting } from "../fusion.ts";
import { translationRequest } from "../../scripts/fusion-terminology.mjs";
import { admitAccountingJson } from "../json-body.ts";

const models = ["local/first", "local/second"];
const proposals = models.map((model, index) => ({ model, content: "adviser reading " + index }));
const config = cached => normalizeFusionConfig({ adviserModels: models, cachedContextProviders: cached ? ["ollama"] : [] });
const system = { role: "system", content: "Use kelvin." };
const user = { role: "user", content: "Report the latest reading." };
const evidence = message => typeof message.content === "string" && message.content.includes("BEGIN ADVISER");

test("single-system profiles use resolved provider ids, including explicit opt-out and custom backends", () => {
  assert.deepEqual(config(false).singleSystemProviders, ["ollama"]);
  assert.equal(buildAggregatorBody({ messages: [system, user] }, config(false), proposals, "local-openai").messages.find(evidence).role, "system");
  assert.equal(buildAggregatorBody({ messages: [system, user] }, normalizeFusionConfig({ singleSystemProviders: [] }), proposals, "ollama").messages.find(evidence).role, "system");
  const opted = normalizeFusionConfig({ singleSystemProviders: ["local-openai", "local-openai"] });
  assert.deepEqual(normalizeFusionConfig(JSON.parse(JSON.stringify(opted))).singleSystemProviders, ["local-openai"]);
  for (const ids of [1, ["Ollama"], Array(9).fill("ollama")]) {
    assert.throws(() => normalizeFusionConfig({ singleSystemProviders: ids }), /single-system providers/);
  }
});

test("Fusion evidence survives first-system selection without replacing caller messages", () => {
  for (const cached of [false, true]) {
    const route = { provider: "ollama", endpoint: "chat_completions", upstream: "final", renames: [] };
    for (const messages of [[system, user], [user], [user, system], [system], [], [{ role: "developer", content: "Use kelvin." }, user]]) {
      const original = { messages, tools: [{ type: "function" }] };
      const bounds = [];
      const cert = prepareFusionAccounting(original, config(cached), route, view => bounds.push(admitAccountingJson(view, "archive").bytes));
      for (let mask = 0; mask < 4; mask++) {
        const selected = proposals.filter((_, index) => mask & 1 << index);
        const body = cert.assemble(selected);
        assert.deepEqual(body.messages.filter(message => !evidence(message)), messages);
        assert.deepEqual(body.tools, original.tools);
        if (mask) {
          const position = body.messages.findIndex(evidence);
          const firstAllowed = position === 0 && !messages.some(m => ["developer", "system"].includes(m.role));
          assert.equal(body.messages[position].role, firstAllowed ? "system" : "user");
          if (cached) assert.equal(position, messages.length);
          if (messages[0]?.role === "developer") assert.equal(body.messages[0].role, "developer");
          for (const draft of selected) assert.ok(body.messages[position].content.includes(draft.content));
        } else assert.deepEqual(body.messages, messages);
        const actual = { ...body, model: "final" };
        cert.assertRoute(body, actual, "ollama", "chat_completions", "final");
        assert.ok(admitAccountingJson(actual, "archive").bytes <= bounds[mask]);
      }
    }
    assert.equal(buildAggregatorBody({ messages: [system, user] }, config(cached), proposals, "elsewhere").messages.find(evidence).role, "system");
  }
});

test("adviser persona retains bounded caller instructions in order while tool output keeps its original projection", () => {
  const original = { messages: [system, user, { role: "developer", content: "Round once." },
    { role: "tool", content: "Observed reading: 28." }] };
  const body = buildAdviserBody(original, models[0], config(false), 0);
  const endpoint = { id: "chat_completions", request_format: "openai_chat_completions" };
  const routed = prepareAdviserBody(body, null, endpoint, config(false), "ollama");
  assert.equal(routed.messages[0].content, [body.messages[0].content, "Use kelvin.", "Round once."].join("\n\n"));
  assert.deepEqual(routed.messages.slice(1), body.messages.filter(message => message.role !== "system"));
  assert.equal(body.messages.filter(message => message.role === "system").length, 3);
  assert.deepEqual(prepareAdviserBody(body, null, endpoint, 0.2).messages, body.messages);
});

test("fragmented privileged history charges separators to the same caller budget", () => {
  const settings = normalizeFusionConfig({ maxInputChars: 1000 });
  const messages = [...Array.from({ length: 999 }, () => ({ role: "system", content: "\0" })), { role: "user", content: "?" }];
  const base = buildAdviserBody({ messages }, models[0], settings, 0);
  const body = prepareAdviserBody(base, null, { id: "chat_completions", request_format: "openai_chat_completions" }, settings, "ollama");
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[1].content, "?");
  const extra = body.messages[0].content.slice(base.messages[0].content.length);
  assert.ok(extra.length + 1 <= settings.maxInputChars);
  assert.match(extra, /\0/);
});

test("translation history preserves the source, glossary and complete examples across both Fusion legs", () => {
  const endpoint = { id: "chat_completions", request_format: "openai_chat_completions" };
  const base = { model: "clawrouter/fusion", product: "Example", from: "English", to: "French",
    source: "Search the index.", glossary: [{ source: "index", target: "index" }], exampleMode: "relevant-history" };
  const workerMaximum = normalizeFusionConfig({ maxInputChars: Number.MAX_SAFE_INTEGER }).maxInputChars;
  assert.doesNotThrow(() => translationRequest({ ...base, adviserMaxInputChars: workerMaximum }));
  assert.throws(() => translationRequest({ ...base, adviserMaxInputChars: workerMaximum + 1 }), /Worker maximum/);
  const initial = translationRequest(base);
  const limit = 1000;
  const remaining = limit - initial.messages.reduce((n, m) => n + m.content.length, 2);
  const example = { source: "index", target: "é".repeat(remaining - 5) };
  const request = translationRequest({ ...base, examples: [{ source: "Long index", target: "x".repeat(4000) }, example],
    adviserMaxInputChars: limit });
  assert.equal(request.messages.length, 4);
  const settings = normalizeFusionConfig({ adviserModels: models, maxInputChars: limit });
  const adviser = buildAdviserBody(request, models[0], settings, 0);
  assert.deepEqual(adviser.messages.slice(1), request.messages);
  const single = prepareAdviserBody(adviser, null, endpoint, settings, "ollama");
  assert.equal(single.messages[0].content, adviser.messages[0].content + "\n\n" + request.messages[0].content);
  assert.deepEqual(single.messages.slice(1), request.messages.slice(1));
  const final = buildAggregatorBody(request, settings, proposals, "ollama");
  assert.deepEqual(final.messages.filter(message => !evidence(message)), request.messages);
});
