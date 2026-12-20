import { readFile } from "node:fs/promises";
import { runExactVote } from "../../../../scripts/fusion-exact-vote.mjs";

const rows = (await readFile(new URL("choices.jsonl", import.meta.url), "utf8")).trim().split("\n").map(line => JSON.parse(line));
const choices = ["A", "B", "C", "D"];
const pools = { openaiClaudePair: ["gpt", "claude"], dense: ["llama", "mistral", "qwen"], frontier: ["llama", "gpt", "claude"],
  five: ["llama", "mistral", "qwen", "gpt", "claude"] };
const results = {};
for (const [name, members] of Object.entries(pools)) {
  const panel = { version: 1, choices, workers: members.map((id, priority) => ({ id, weight: 1, priority })) };
  let questions = 0, calls = 0, strictCalls = 0, correct = 0;
  for (const row of rows) {
    if (row.gold.length !== 1) continue;
    const invoke = id => row.answers[id];
    const full = await runExactVote(panel, invoke, { earlyStop: false });
    const early = await runExactVote(panel, invoke);
    if (early.answer !== full.answer) throw new Error("early decision changed the full-panel answer");
    // Original equal-weight certificate: the first lead strictly greater
    // than the count of unseen workers. Null votes earn no points.
    const counts = new Map(choices.map(c => [c, 0]));
    let strict = 0;
    for (const id of members) {
      strict++;
      const vote = row.answers[id];
      if (vote !== null) counts.set(vote, counts.get(vote) + 1);
      const [first, second] = [...counts.values()].sort((a, b) => b - a);
      if (first - second > members.length - strict) break;
    }
    questions++;
    calls += early.called.length;
    strictCalls += strict;
    correct += Number(row.gold.includes(early.answer));
  }
  results[name] = { questions, fullCalls: questions * members.length, strictCalls, calls, correct };
}
console.log(JSON.stringify(results, null, 2));
