import assert from "node:assert/strict";
import test from "node:test";
import { boundedFusionText, hasFusionText } from "../../shared/fusion-context.ts";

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
