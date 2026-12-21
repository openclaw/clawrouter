import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const study = load('results.json');
const checks = load('draft-checks.json');
const tasks = ['bytes', 'camel', 'trim', 'ms'];
const roots = ['qwen3-coder-next:q4_K_M', 'llama3.3:70b-instruct-q4_K_M'];
const pair = (task, root) => JSON.stringify([task, root]);
const expected = new Set(tasks.flatMap(task => roots.map(root => pair(task, root))));
assert.equal(checks.length, expected.size);
assert.equal(study.blocks.length, expected.size);
assert.deepEqual(new Set(checks.map(e => pair(e.task, e.root))), expected);
const policies = {};
for (const policy of ['always', 'public', 'relations']) {
  const blocks = [];
  const totals = { logicalReviews: 0, reads: 0, solved: 0, skipped: 0, lost: 0, gained: 0, publicPassingImperfect: 0, relationCaught: 0, promptTokens: 0, outputTokens: 0 };
  for (const [i, { task, root, arms }] of study.blocks.entries()) {
    const evidence = checks[i];
    assert.deepEqual([evidence.task, evidence.root, evidence.edit], [task, root, arms.draft.edit]);
    const [draft, mentor, revision] = arms.cross_critic.requests;
    assert.deepEqual(arms.draft.requests, [draft]);
    assert.equal(study.usage[draft].model, root);
    assert.equal(study.usage[revision].model, root);
    const publicPass = evidence.compilerPassed && evidence.runtimePassed;
    const advisoryPass = evidence.relations !== null && evidence.relations.passed === evidence.relations.total;
    const skip = policy !== 'always' && publicPass && (policy === 'public' || advisoryPass);
    const called = !skip;
    const selected = skip ? arms.draft : arms.cross_critic;
    const imperfect = evidence.runtimePassed && !arms.draft.solved;
    totals.publicPassingImperfect += Number(imperfect);
    totals.relationCaught += Number(imperfect && evidence.relations.passed < evidence.relations.total);
    totals.logicalReviews += Number(called);
    totals.skipped += Number(!called);
    totals.solved += Number(selected.solved);
    totals.lost += Number(arms.cross_critic.solved && !selected.solved);
    totals.gained += Number(!arms.cross_critic.solved && selected.solved);
    totals.reads += selected.requests.length;
    for (const id of selected.requests) {
      totals.promptTokens += study.usage[id].prompt_tokens;
      totals.outputTokens += study.usage[id].output_tokens;
    }
    blocks.push({ task, root, called, solved: selected.solved, logicalReads: selected.requests.length,
      selectedHiddenPassed: selected.selected_hidden_passed });
  }
  policies[policy] = { blocks, totals };
}
console.log(JSON.stringify(policies, null, 2));
