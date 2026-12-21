import assert from "node:assert/strict";
import { arms, digest, readArchive, transcript } from "./archives.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boundedAdviserHistory, draftReviewHistory } from "../../../../shared/fusion-context.ts";

const [indexDir, simulationDir] = process.argv.slice(2);
if (!indexDir || !simulationDir) throw new Error("Usage: node replay.mjs INDEX_DIRECTORY SIMULATION_DIRECTORY");
const input = JSON.parse(readFileSync(new URL("sample.json", import.meta.url), "utf8"));

const scores = {};
let commonTasks, commonSimulator;
for (const [arm, [submission, hash]] of Object.entries(arms)) {
  const index = readArchive(join(indexDir, submission + "-bank-index.json"), hash);
  assert.equal(index.info.git_commit, "fc0055dc4e0a316c3f83133267fbd6faaa770992");
  assert.equal(index.info.seed, 300);
  const tasks = [...index.tasks].sort((a, b) => a.id.localeCompare(b.id, "en"));
  if (commonTasks) {
    assert.deepEqual(tasks, commonTasks);
    assert.deepEqual(index.info.user_info, commonSimulator);
  }
  commonTasks = tasks;
  commonSimulator = index.info.user_info;
  const key = t => digest("fusion-draft-evidence-v1/" + t.id);
  const selected = [...tasks].sort((a, b) => key(a).localeCompare(key(b), "en")).slice(0, 24);
  const samples = input.filter(r => r.arm === arm);
  assert.deepEqual(samples.map(s => s.task), selected.map(t => t.id));
  const stats = { drafts: 0, withToolResults: 0, invalid: 0, fit24000: 0, fit200000: 0, smallest: null, largest: 0 };
  for (const s of samples) {
    const match = index.simulation_index.filter(r => r.task_id === s.task && r.trial === 0);
    assert.equal(match.length, 1);
    assert.equal(match[0].id, s.id);
    const run = readArchive(join(simulationDir, s.id + ".json.gz"), s.sha256, s.bytes);
    assert.deepEqual([run.id, run.task_id, run.trial, run.seed], [s.id, s.task, 0, 626729]);
    const history = transcript(run.messages);
    assert.ok(history);
    stats.drafts++;
    if (history.some(m => m.role === "tool")) stats.withToolResults++;
    const whole = draftReviewHistory(history, Infinity);
    if (!("messages" in whole)) { stats.invalid++; continue; }
    const size = whole.messages.reduce((n, m) => n + m.content.length, 0);
    stats.smallest = Math.min(stats.smallest ?? size, size);
    stats.largest = Math.max(stats.largest, size);
    for (const limit of [24000, 200000]) {
      const result = draftReviewHistory(history, limit);
      if ("messages" in result) {
        assert.deepEqual(boundedAdviserHistory(result.messages, limit), whole.messages);
        stats["fit" + limit]++;
      } else assert.deepEqual(result, { skip: "input_limit" });
    }
  }
  scores[arm] = stats;
}
console.log(JSON.stringify(scores, null, 2));
