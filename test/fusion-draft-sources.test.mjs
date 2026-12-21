import assert from "node:assert/strict";
import test from "node:test";
import { draftSourceRequest } from "../scripts/fusion-draft-sources.mjs";
import { draftReviewHistory } from "../shared/fusion-context.ts";

const body = { model: "clawrouter/fusion", temperature: 0, messages: [
  { role: "developer", content: "Follow the published notice." },
  { role: "user", content: "When is parcel pickup?" },
  { role: "assistant", content: null, tool_calls: [{ id: "x", type: "function", function: { name: "lookup", arguments: "{}" } }] },
  { role: "tool", tool_call_id: "x", content: "red herring ".repeat(3000) },
  { role: "assistant", content: "The concert starts Friday." }, { role: "user", content: "Check against the concert calendar." },
] };
const document = (id, title, content) => ({ id, title, content });

test("rank on the customer's actual request and give the writer the same sources", () => {
  const source = document("notice", "Parcel pickup", 'Pickup is "Tuesday".\n📦');
  const corpus = [document("calendar", "concert calendar", "The concert starts Friday."), { ...source, internal: "private" }];
  const result = draftSourceRequest(body, corpus);
  assert.deepEqual(result.sourceIds, ["notice"]);
  assert.deepEqual(result.headers, { "x-clawrouter-fusion-review": "draft-text" });
  assert.deepEqual(result.body.messages.slice(0, -1), body.messages.slice(0, -1));
  assert.equal(result.body.temperature, 0);
  const text = result.body.messages.at(-1).content;
  assert.deepEqual(JSON.parse(text.slice(text.indexOf("[{"))), [source]);
  assert.equal(body.messages.at(-1).content, "Check against the concert calendar.");
  const review = draftReviewHistory(result.body.messages, 24000, "draft-text");
  assert.deepEqual(review.messages.at(-1), result.body.messages.at(-1));
  assert.equal(review.messages.some(m => m.content.includes("red herring")), false);
});

test("whole serialized references and instruction joins fit the exact input allowance", () => {
  const docs = [document("a", "pickup", "🌍\n".repeat(400)), document("b", "parcel", "b ".repeat(240))];
  const ready = draftSourceRequest(body, docs);
  const turns = draftReviewHistory(ready.body.messages, 24000, "draft-text").messages;
  const size = turns.reduce((n, m) => n + m.content.length + (m.role === "developer" ? 2 : 0), 0);
  assert.deepEqual(draftSourceRequest(body, docs, size), ready);
  const shorter = draftSourceRequest(body, docs, size - 1);
  assert.equal(shorter.sourceIds.length, 1);
  assert.ok(draftReviewHistory(shorter.body.messages, size - 1, "draft-text").messages);
  assert.deepEqual(draftSourceRequest(body, [docs[0]], 1000), { status: "no_source_selected" });
  assert.deepEqual(draftSourceRequest(body, [document("z", "music", "guitar")]), { status: "no_source_selected" });
  assert.throws(() => draftSourceRequest(body, [docs[0], docs[0]]), /distinct ID/);
  assert.throws(() => draftSourceRequest({ ...body, messages: body.messages.filter(m => m.role !== "tool") }, docs), /Complete/);
  const huge = { ...body, messages: [...body.messages.slice(0, -1), { role: "user", content: "x".repeat(1001) }] };
  assert.deepEqual(draftSourceRequest(huge, docs, 1000), { status: "history_too_large" });
});

test("keep an external retriever's order while validating the selected corpus", () => {
  const first = document("first", "Office", "Weekdays only");
  const second = document("second", "Pickup", "Tuesday");
  assert.deepEqual(draftSourceRequest(body, [first, second], 1000, "given").sourceIds, ["first", "second"]);
  assert.deepEqual(draftSourceRequest(body, [first, second], 1000).sourceIds, ["second"]);
  assert.throws(() => draftSourceRequest(body, [first, first], 1000, "given"), /distinct ID/);
  assert.throws(() => draftSourceRequest(body, [], 1000, "unknown"), /Source order/);
});
