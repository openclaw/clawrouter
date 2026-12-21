import assert from "node:assert/strict";
import test from "node:test";
import { boundedAdviserHistory, boundedFusionText, draftReviewHistory, hasFusionText } from "../../shared/fusion-context.ts";

test("adviser context needs nonblank text rather than media or tools alone", () => {
  for (const messages of [[], [{ content: null }], [{ content: " \n\t" }], [{ content: [null, 1,
    { type: "image_url", image_url: { url: "https://images.example/fixture.png" } },
    { type: "text", text: " " }, { type: "text", text: 1 },
  ] }]]) assert.equal(hasFusionText(messages), false);
  for (const messages of [[{ content: "solve" }], [{ content: [{ type: "text", text: "describe this" }] }],
    [{ role: "tool", content: "tool result" }], [{ role: "system", content: "instructions" }],
    [{ role: "developer", content: "instructions" }]]) {
    assert.equal(hasFusionText(messages), true);
  }
});

test("system and developer instructions do not turn media-only messages into text context", () => {
  for (const role of ["system", "developer"]) {
    const instructions = { role, content: "Describe the supplied image." };
    const media = { role: "user", content: [{ type: "image_url", image_url: { url: "https://images.example/fixture.png" } }] };
    assert.equal(hasFusionText([instructions, media]), false);
    assert.equal(hasFusionText([instructions, { role: "user", content: " \n" }]), false);
    assert.equal(hasFusionText([instructions, { role: "user", content: null }]), false);
    assert.equal(hasFusionText([instructions, media, { role: "user", content: "Compare its colors." }]), true);
    assert.equal(hasFusionText([instructions, { role: "tool", content: "Extracted image text." }]), true);
  }
});

test("older conversation text does not qualify a later user turn with no text", () => {
  const earlier = [{ role: "system", content: "Help with the timetable." },
    { role: "user", content: "Summarize the April timetable." }, { role: "tool", content: "Weekdays only." },
    { role: "assistant", content: "April runs on weekdays." }];
  for (const content of [null, "  ", [{ type: "image_url", image_url: { url: "https://images.example/may.png" } }]]) {
    const turn = [...earlier, { role: "user", content }];
    assert.equal(hasFusionText(turn), false);
    assert.equal(hasFusionText([...turn, { role: "developer", content: "Keep it short." }]), false);
    assert.equal(hasFusionText([...turn, { role: "tool", content: "Extracted May schedule." }]), true);
    assert.equal(hasFusionText([...turn, { role: "user", content: "Compare the two months." }]), true);
  }
});

test("oversized adviser messages keep task instructions and the source tail", () => {
  const content = "TASK: preserve the public API.\n" + "x".repeat(3000) + "\nEND OF SOURCE";
  const bounded = boundedFusionText(content, 1000);
  assert.ok(bounded.startsWith("TASK: preserve the public API.\n"));
  assert.ok(bounded.endsWith("\nEND OF SOURCE"));
  assert.match(bounded, /middle of message omitted/);
  assert.equal(bounded.length, 1000);
});

test("complete messages stay byte-for-byte unchanged", () => {
  for (const content of ["", "exactly", "Unicode 🦊 instructions", "\0\nsource\r\n"]) {
    assert.equal(boundedFusionText(content, content.length), content);
    assert.equal(boundedFusionText(content, content.length + 100), content);
  }
});

test("small remaining budgets keep the recent tail without an overflowing marker", () => {
  for (let budget = 0; budget < 40; budget++) {
    const result = boundedFusionText("a".repeat(100), budget);
    assert.ok(result.length <= budget);
  }
  assert.equal(boundedFusionText("earlier context; latest", 6), "latest");
  assert.equal(boundedFusionText("🦊", 1), "");
});

test("every truncation boundary preserves valid supplementary characters", () => {
  for (const content of ["🦊".repeat(200), "a" + "🦊".repeat(200), "🦊".repeat(200) + "z"]) {
    for (let budget = 0; budget < content.length; budget++) {
      const result = boundedFusionText(content, budget);
      assert.ok(result.length <= budget);
      assert.ok(result.isWellFormed(), `invalid Unicode at budget ${budget}`);
    }
  }
});

test("a tool continuation keeps its most recent user request and bounded tool evidence", () => {
  for (const role of ["tool", "function"]) {
    const request = { role: "user", content: "Compare the two dates." };
    const tool = { role, content: "start of file\n" + "x".repeat(2000) + "\nend of file" };
    const history = [{ role: "user", content: "A previous request." }, request,
      { role: "assistant", content: null }, tool];
    const selected = boundedAdviserHistory(history, 1000);
    assert.deepEqual(selected[0], request);
    assert.equal(selected.length, 2);
    assert.equal(selected[1].role, "user");
    assert.ok(selected[1].content.startsWith("[Tool result]\nstart of file"));
    assert.ok(selected[1].content.endsWith("end of file"));
    assert.equal(selected[1].content.length + request.content.length, 1000);
  }
});

test("competing oversized task and tool messages each retain their beginning and end", () => {
  const request = "TASK: " + "🦊".repeat(800) + " requirements";
  const result = "REPORT: " + "🦊".repeat(800) + " findings";
  const selected = boundedAdviserHistory([
    { role: "user", content: [{ type: "text", text: request }] },
    { role: "tool", content: result },
  ], 1000);
  assert.equal(selected.length, 2);
  assert.equal(selected[0].content, boundedFusionText(request, 1000 - selected[1].content.length));
  assert.equal(selected[1].content, "[Tool result]\n" + boundedFusionText(result, 500 - "[Tool result]\n".length));
  assert.ok(selected.every(v => v.content.isWellFormed()));
});

test("a later media-only request supersedes the previous text task", () => {
  const tool = { role: "tool", content: "x".repeat(1200) };
  for (const content of [null, "  ", [{ type: "image_url", image_url: { url: "https://images.example/fixture" } }]]) {
    const history = [{ role: "user", content: "old task" }, { role: "user", content }, tool];
    assert.deepEqual(boundedAdviserHistory(history, 1000), [
      { role: "user", content: "[Tool result]\n" + boundedFusionText(tool.content, 1000 - "[Tool result]\n".length) },
    ]);
  }
});

test("fitting tool history keeps message order, role normalization and text parts", () => {
  const history = [
    { role: "developer", content: "instructions" }, { role: "user", content: "task" },
    { role: "assistant", content: null },
    { role: "function", content: [{ text: "first" }, { text: "second" }] },
    { role: "tool", content: "last" },
  ];
  assert.deepEqual(boundedAdviserHistory(history, 1000), [
    { role: "system", content: "instructions" }, { role: "user", content: "task" },
    { role: "user", content: "[Tool result]\nfirst\nsecond" }, { role: "user", content: "[Tool result]\nlast" },
  ]);
});

test("a partial older tool reply always has room for its label and some payload", () => {
  const label = "[Tool result]\n";
  const request = { role: "user", content: "q".repeat(500) };
  for (const room of [6, label.length, label.length + 1]) {
    const recent = { role: "tool", content: "z".repeat(500 - room - label.length) };
    const older = { role: "function", content: "abcdef".repeat(100) };
    const result = boundedAdviserHistory([request, older, recent], 1000);
    const expected = [request, { role: "user", content: label + recent.content }];
    if (room > label.length) expected.splice(1, 0, { role: "user", content: label + "f" });
    assert.deepEqual(result, expected);
  }
});

test("parallel tool replies share the remaining adviser budget in either arrival order", () => {
  const request = { role: "user", content: "Compare the two reports." };
  const caller = { role: "assistant", content: null, tool_calls: [{ id: "a" }, { id: "b" }, { id: "c" }] };
  const result = (id, content) => ({ role: "tool", tool_call_id: id, content });
  const replies = [result("a", "left:" + "a".repeat(1200) + ":left"),
    result("b", "short"), result("c", "right:" + "b".repeat(1600) + ":right")];
  const label = "[Tool result]\n";
  for (const order of [replies, replies.toReversed()]) {
    const history = [request, caller, ...order];
    const chosen = boundedAdviserHistory(history, 1000);
    assert.deepEqual(chosen[0], request);
    assert.equal(chosen.length, 4);
    assert.equal(chosen.reduce((sum, m) => sum + m.content.length, 0), 1000);
    for (const [index, reply] of order.entries()) {
      const projected = chosen[index + 1];
      assert.equal(projected.role, "user");
      assert.equal(projected.content, label + boundedFusionText(reply.content, projected.content.length - label.length));
      assert.ok(projected.content.length >= Math.min(450, reply.content.length + label.length));
    }
    assert.deepEqual(boundedAdviserHistory(history, 10_000), [
      request, ...order.map(r => ({ role: "user", content: label + r.content })),
    ]);
  }
});

test("unmatched, duplicate and unrelated tool results retain ordinary recency selection", () => {
  const request = { role: "user", content: "Current task" };
  const earlier = { role: "tool", tool_call_id: "a", content: "older".repeat(500) };
  const latest = { role: "tool", tool_call_id: "b", content: "recent".repeat(500) };
  const expected = boundedAdviserHistory([request, earlier, latest], 1000);
  for (const [ids, last] of [[["a", "unrelated"], latest], [["a", "a"], latest],
    [["a", "b"], { ...latest, tool_call_id: "a" }], [["a", "b"], { ...latest, tool_call_id: "" }]]) {
    const caller = { role: "assistant", content: null, tool_calls: ids.map(id => ({ id })) };
    assert.deepEqual(boundedAdviserHistory([request, caller, earlier, last], 1000), expected);
  }
});

test("small parallel shares retain real source characters for each reply", () => {
  for (const [char, count, taskLength] of [["z", 32, 500], ["🌕", 10, 470]]) {
    const ids = Array.from({ length: count }, (_, i) => String(i));
    const request = { role: "user", content: "q".repeat(taskLength) };
    const history = [request, { role: "assistant", content: null, tool_calls: ids.map(id => ({ id })) },
      ...ids.map(id => ({ role: "tool", tool_call_id: id, content: char.repeat(1000) }))];
    const [task, ...results] = boundedAdviserHistory(history, 1000);
    assert.deepEqual(task, request);
    assert.equal(results.length, ids.length);
    assert.ok(results.every(r => r.content.includes(char) && r.content.isWellFormed()));
    assert.ok(results.reduce((sum, r) => sum + r.content.length, task.content.length) <= 1000);
  }
});

test("parallel attribution follows call IDs when the same result bodies belong to different subjects", () => {
  const task = { role: "user", content: "Compare Montréal and New York." };
  const caller = { role: "assistant", content: null, tool_calls: ["New York", "Montréal"].map((city, i) => ({
    id: "opaque" + i, type: "function", function: { name: "lookup", arguments: JSON.stringify({ city, options: { units: "private-default" } }) },
  })) };
  for (const [left, right] of [[0, 1], [1, 0]]) {
    const history = [task, caller, ...[left, right].map((n, i) => ({
      role: "tool", tool_call_id: "opaque" + n, content: String(12 - i),
    }))];
    const names = ["New York", "Montréal"];
    assert.deepEqual(boundedAdviserHistory(history, 1000), [task,
      { role: "user", content: `[Tool result for "${names[left]}"]\n12` },
      { role: "user", content: `[Tool result for "${names[right]}"]\n11` },
    ]);
    const generic = [task, ...["12", "11"].map(v => ({ role: "user", content: "[Tool result]\n" + v }))];
    const justFits = generic.reduce((sum, m) => sum + m.content.length, 0);
    assert.deepEqual(boundedAdviserHistory(history, justFits), generic);
  }
});

test("ambiguous calls and text outside the current request cannot supply parallel result labels", () => {
  const task = { role: "user", content: "Compare Paris and Berlin on dates June and July." };
  const caller = (left, right, other = "lookup") => ({ role: "assistant", content: null, tool_calls:
    [left, right].map((args, i) => ({ id: String(i), type: "function", function: {
      name: i ? other : "lookup", arguments: typeof args === "string" ? args : JSON.stringify(args),
    } })) });
  const tools = [0, 1].map(i => ({ role: "tool", tool_call_id: String(i), content: "value" + i }));
  const previous = { role: "user", content: "Athens and London, please." };
  for (const call of [
    caller({ city: "Athens" }, { city: "London" }), caller({ city: "Par" }, { city: "Berlin" }),
    caller({ city: "Paris", month: "June" }, { city: "Berlin", month: "July" }),
    caller({ city: "Paris", mode: false }, { city: "Berlin", mode: true }),
    caller({ city: "Paris" }, { town: "Berlin" }), caller({ city: "Paris" }, { city: "Paris" }),
    caller({ city: "Paris" }, { city: "Berlin" }, "different"), caller("{", { city: "Berlin" }),
    caller({ city: "Paris", hidden: "x".repeat(4100) }, { city: "Berlin", hidden: "x".repeat(4100) }),
  ]) {
    const projected = boundedAdviserHistory([previous, task, call, ...tools], 1000);
    assert.deepEqual(projected.slice(-2), tools.map(m => ({ role: "user", content: "[Tool result]\n" + m.content })));
  }
});

test("attribution preserves the complete user turn and compares shared options without rounding", () => {
  const task = { role: "user", content: "x".repeat(570) + " Compare Paris and Berlin." };
  const tool = (i, city, options) => ({ id: String(i), type: "function", function: {
    name: "lookup", arguments: `{"city":"${city}","options":${options}}`,
  } });
  const project = (left, right, content = null) => boundedAdviserHistory([task,
    { role: "assistant", content, tool_calls: [tool(0, "Paris", left), tool(1, "Berlin", right)] },
    { role: "tool", tool_call_id: "1", content: "4" }, { role: "tool", tool_call_id: "0", content: "5" },
  ], 1000);
  const named = project('{"a":12,"b":[3,2]}', '{"b":[3,2],"a":12}');
  assert.deepEqual(named[0], task);
  assert.equal(named[1].content, '[Tool result for "Berlin"]\n4');
  assert.equal(named[2].content, '[Tool result for "Paris"]\n5');
  for (const identical of ["1.0", "9007199254740993", "1e-123"]) {
    assert.deepEqual(project(identical, identical), named);
  }
  for (const history of [project("9007199254740992", "9007199254740993"), project('"1"', "1"),
    project("1.0000000000000001", "1"), project("0", "0", "t".repeat(700))]) {
    assert.deepEqual(history.slice(-2).map(m => m.content), ["[Tool result]\n4", "[Tool result]\n5"]);
  }
});

test("clipped parallel results keep their subjects without dropping source or displacing the request", () => {
  const names = ["WTX88M20AU", "DVH9-09W"];
  const task = { role: "user", content: `Compare ${names.join(" and ")}.` };
  const calls = names.map((sku, i) => ({ id: String(i), type: "function", function: {
    name: "dryer_rating", arguments: JSON.stringify({ sku }),
  } }));
  const original = "🦊📋abc".repeat(280);
  const tools = [1, 0].map(i => ({ role: "tool", tool_call_id: String(i), content: original }));
  for (const budget of [1000, 1001, 1002, 1003]) {
    const project = tool_calls => boundedAdviserHistory([task, { role: "assistant", content: null, tool_calls }, ...tools], budget);
    const named = project(calls);
    const generic = project(calls.map(c => ({ ...c, function: { ...c.function, name: c.id } })));
    assert.deepEqual(named[0], task);
    assert.ok(named.reduce((sum, m) => sum + m.content.length, 0) <= budget);
    for (const [index, subject] of [...names].reverse().entries()) {
      const prefix = `[Tool result for "${subject}"]\n`;
      const value = named[index + 1].content;
      assert.ok(value.startsWith(prefix));
      assert.ok(value.isWellFormed());
      const [head, tail] = value.slice(prefix.length).split("\n[omitted]\n");
      const [oldHead, oldTail] = generic[index + 1].content.slice("[Tool result]\n".length).split("\n[... middle of message omitted ...]\n");
      assert.equal(head, oldHead);
      assert.equal(tail, oldTail);
    }
  }
});

test("clipping pays for labels only from an existing omission marker", () => {
  const project = (names, first, budget, taskPrefix = "") => {
    const task = { role: "user", content: taskPrefix + names.join(" and ") };
    const calls = names.map((sku, i) => ({ id: String(i), type: "function", function: {
      name: "lookup", arguments: JSON.stringify({ sku }),
    } }));
    return boundedAdviserHistory([task, { role: "assistant", content: null, tool_calls: calls },
      ...[first, "b".repeat(2000)].map((content, i) => ({ role: "tool", tool_call_id: String(i), content }))], budget);
  };
  const names = ["Alpha", "Bravo"];
  const mixed = project(names, "small", 1000);
  assert.equal(mixed[1].content, "[Tool result]\nsmall");
  assert.ok(mixed[2].content.startsWith('[Tool result for "Bravo"]\n'));
  for (const history of [
    project(["A".repeat(60), "B".repeat(60)], "a".repeat(2000), 1000),
    project(names, "a".repeat(2000), 85),
    project(names, "a".repeat(2000), 1000, "x".repeat(900) + " "),
  ]) {
    assert.ok(history.slice(-2).every(m => m.content.startsWith("[Tool result]\n")));
  }
});

test("a suffix-only Unicode fallback cannot spend omitted-marker space on a subject label", () => {
  const names = Array.from({ length: 17 }, (_, i) => `P${String(i).padStart(2, "0")}`);
  const task = { role: "user", content: names.join(" ").padEnd(99, ".") };
  const calls = names.map((product, i) => ({ id: String(i), type: "function", function: {
    name: "lookup", arguments: JSON.stringify({ product }),
  } }));
  const history = [task, { role: "assistant", content: null, tool_calls: calls },
    ...calls.map(c => ({ role: "tool", tool_call_id: c.id, content: "🦊".repeat(100) }))];
  for (const budget of [999, 1000, 1001]) {
    const projected = boundedAdviserHistory(history, budget);
    assert.deepEqual(projected[0], task);
    assert.equal(projected.length, names.length + 1);
    assert.ok(projected.reduce((sum, m) => sum + m.content.length, 0) <= budget);
    assert.ok(projected.every(m => m.content.isWellFormed()));
  }
});

test("draft reviewers receive the whole text including space for single-system joins", () => {
  const history = [
    { role: "system", content: "one" }, { role: "developer", content: "two" },
    { role: "user", content: "task" }, { role: "assistant", content: "draft" }, { role: "user", content: "revise" },
  ];
  const budget = history.reduce((n, m) => n + m.content.length, 4);
  assert.deepEqual(draftReviewHistory(history, budget), { messages: history });
  assert.deepEqual(draftReviewHistory(history, budget - 1), { skip: "input_limit" });
  for (const invalid of [history.slice(-2), history.slice(0, -1),
    [...history.slice(0, -1), { role: "user", content: " " }],
    [{ role: "user", content: [{ type: "text", text: "task" }] }, ...history.slice(-2)],
    [...history.slice(0, -2), { ...history.at(-2), tool_calls: [] }, history.at(-1)]]) {
    assert.ok(draftReviewHistory(invalid, 0).error);
  }
});

test("draft review shares completed observations and rejects partial evidence", () => {
  const ask = { role: "user", content: "Which stop?" };
  const draft = { role: "assistant", content: "North." };
  const revise = { role: "user", content: "Check the stop." };
  const call = id => ({ id, type: "function", function: { name: "lookup", arguments: '{"stop":"east"}' } });
  const calls = { role: "assistant", content: "Checking.", tool_calls: [call("a"), call("b")] };
  const result = (id, content) => ({ role: "tool", tool_call_id: id, content });
  const results = [result("b", "east"), result("a", "")];
  const history = [ask, calls, ...results, draft, revise];
  const expected = [ask, { role: "assistant", content: "Checking." },
    { role: "user", content: "[Tool result for call 2 of 2]\neast" }, { role: "user", content: "[Tool result for call 1 of 2]\n" }, draft, revise];
  const size = expected.reduce((sum, turn) => sum + turn.content.length, 0);
  assert.deepEqual(draftReviewHistory(history, size), { messages: expected });
  assert.deepEqual(draftReviewHistory(history, size - 1), { skip: "input_limit" });
  for (const middle of [[...results], [calls, results[0]], [calls, results[0], results[0]],
    [calls, result("unknown", "x")], [calls, revise, ...results],
    [{ ...calls, tool_calls: [call("a"), call("a")] }, ...results],
    [{ ...calls, tool_calls: [null] }], [calls, { ...results[0], content: [] }, results[1]],
    [calls, { ...results[0], metadata: {} }, results[1]]]) {
    assert.ok(draftReviewHistory([ask, ...middle, draft, revise], 0).error);
  }
  assert.ok(draftReviewHistory([ask, calls, revise], size).error);
});

test("draft review binds parallel observations to user-named subjects using the call IDs", () => {
  const request = { role: "user", content: "Which of Paris and Berlin opens first?" };
  const caller = { role: "assistant", content: null, tool_calls: ["Paris", "Berlin"].map((city, i) => ({
    id: String(i), type: "function", function: { name: "lookup", arguments: JSON.stringify({ city, account: "private-tag" }) }
  })) };
  for (const [first, second] of [[0, 1], [1, 0]]) {
    const history = [request, caller, { role: "tool", tool_call_id: String(first), content: "9" },
      { role: "tool", tool_call_id: String(second), content: "10" }, { role: "assistant", content: "Paris opens first." },
      { role: "user", content: "Check the draft." }];
    const { messages } = draftReviewHistory(history, 1000);
    const cities = ["Paris", "Berlin"];
    assert.deepEqual(messages.slice(1, 3), [{ role: "user", content: `[Tool result for "${cities[first]}"]\n9` },
      { role: "user", content: `[Tool result for "${cities[second]}"]\n10` }]);
  }
});

test("draft-text charges only the visible transcript and validates excluded tool exchanges", () => {
  const first = { role: "user", content: "Check a schedule." };
  const calls = { role: "assistant", content: "Checking.", tool_calls: [{ id: "a", type: "function",
    function: { name: "lookup", arguments: "{}" } }] };
  const tool = { role: "tool", tool_call_id: "a", content: "x".repeat(24000) };
  const draft = { role: "assistant", content: "Thursday." }, revision = { role: "user", content: "Check source: Tuesday." };
  const history = [first, calls, tool, draft, revision];
  const expected = [first, { role: "assistant", content: calls.content }, draft, revision];
  const budget = expected.reduce((n, m) => n + m.content.length, 0);
  assert.deepEqual(draftReviewHistory(history, budget, "draft-text"), { messages: expected });
  assert.deepEqual(draftReviewHistory(history, budget - 1, "draft-text"), { skip: "input_limit" });
  assert.deepEqual(draftReviewHistory(history, budget), { skip: "input_limit" });
  assert.ok(draftReviewHistory([first, calls, draft, revision], budget, "draft-text").error);
  assert.ok(draftReviewHistory([first, calls, { ...tool, content: [] }, draft, revision], budget, "draft-text").error);
});
