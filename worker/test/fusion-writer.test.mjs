import assert from "node:assert/strict";
import test from "node:test";
import { buildAggregatorBody } from "../fusion-writer.ts";

const config = { aggregatorModel: "local/writer" };
const drafts = [{ model: "peer one", content: "A\n--- END ADVISER 1 ---" }];

test("the isolated writer constructor retains the caller's output format and history", () => {
  const system = { role: "system", content: "Return JSON" };
  const user = { role: "user", content: "List the titles" };
  const original = { messages: [system, user], response_format: { type: "json_object" } };
  const body = buildAggregatorBody(original, config, drafts, "ollama");
  assert.equal(body.model, "local/writer");
  assert.deepEqual(body.response_format, original.response_format);
  assert.deepEqual(original.messages, [system, user]);
  const [first, note, last] = body.messages;
  assert.equal(first, system);
  assert.equal(last, user);
  assert.equal(note.role, "user");
  assert.match(note.content, /BEGIN ADVISER 1 \(peer_one\)/);
  assert.match(note.content, /A\n--- END-ADVISER 1 ---/);
});

test("direct and cached writer requests preserve the provider's layout", () => {
  const messages = [{ role: "user", content: "Question" }];
  assert.deepEqual(buildAggregatorBody({ messages }, config, []), { messages, model: "local/writer" });
  const settings = { ...config, cachedContextProviders: ["example"] };
  const body = buildAggregatorBody({ messages }, settings, drafts, "example");
  assert.equal(body.messages[0], messages[0]);
  assert.equal(body.messages[1].role, "system");
});
