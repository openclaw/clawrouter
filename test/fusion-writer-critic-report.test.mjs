import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const fixture = name => JSON.parse(readFileSync(
  new URL(`../benchmarks/fusion/fixtures/large-writer-critic/${name}.json`, import.meta.url), 'utf8',
));
const solved = raw => [raw.public, raw.hidden].every(check => check.executable && check.passed === check.total);

test('the published maintenance decisions use only public evidence for fallback', () => {
  const study = fixture('results');
  const official = fixture('upstream-results');
  const roots = Object.keys(study.models);
  const expected = new Set(['bytes', 'camel', 'trim', 'ms'].flatMap(task => roots.map(root => task + '/' + root)));
  assert.equal(expected.size, 8);
  assert.equal(official.checked_arms, expected.size * 5);
  const reads = new Set();
  for (const {task, root, arms} of study.blocks) {
    assert.ok(expected.delete(task + '/' + root));
    assert.deepEqual(arms.cross_critic.requests.slice(0, 2), arms.peer_takes_over.requests.slice(0, 2));
    for (const [name, arm] of Object.entries(arms)) {
      const fallback = name !== 'draft' && (!arm.raw.public.executable || arm.raw.public.passed < arms.draft.raw.public.passed);
      const chosen = fallback ? arms.draft : arm;
      assert.equal(arm.retained_draft, fallback);
      assert.equal(arm.selected_hidden_passed, chosen.raw.hidden.passed);
      assert.equal(arm.solved, solved(chosen.raw));
      for (const id of arm.requests) {
        assert.ok(Object.hasOwn(study.usage, id));
        reads.add(id);
      }
    }
  }
  assert.equal(expected.size, 0);
  assert.equal(reads.size, study.distinct_calls);
  assert.equal(study.physically_executed_calls, study.original_distinct_calls + study.additional_calls);
});
