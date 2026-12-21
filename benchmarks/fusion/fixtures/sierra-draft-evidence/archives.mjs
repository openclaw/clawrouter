import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

export const arms = {
  opus: ["claude-opus-5_sierra_2026-08-04", "fc8c4628edf03a1ee66337ac6cbc0d8e0d5d9b2c0435f55faa380704355c4de1"],
  gpt: ["gpt-5-5_sierra_2026-05-05", "548003eb1c04147909a31a42bba0425ee4f3b3452d5e9190fb161e00334abbfe"],
};
const revision = { role: "user", content: "Check this draft against the customer's request and supplied observations, then return the corrected answer." };
export const digest = value => createHash("sha256").update(value).digest("hex");
export function readArchive(path, hash, bytes) {
  const compressed = readFileSync(path);
  assert.equal(digest(compressed), hash);
  if (bytes !== undefined) assert.equal(compressed.length, bytes);
  return JSON.parse(gunzipSync(compressed));
}

export function transcript(messages) {
  const end = messages.findLastIndex(m => m.role === "assistant" && !m.tool_calls?.length && m.content?.trim());
  if (end < 0) return null;
  const turns = [];
  for (const m of messages.slice(0, end + 1)) {
    if (m.role === "tool" && m.requestor === "assistant") {
      turns.push({ role: "tool", tool_call_id: m.id, content: m.content });
    } else if (m.role === "assistant" && m.tool_calls?.length) {
      const tool_calls = m.tool_calls.map(call => {
        assert.equal(call.requestor, "assistant");
        return { id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } };
      });
      turns.push({ role: "assistant", content: m.content, tool_calls });
    } else if (["user", "assistant"].includes(m.role) && m.content?.trim()) {
      turns.push({ role: m.role, content: m.content });
    }
  }
  return [...turns, revision];
}
