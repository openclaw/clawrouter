import assert from 'node:assert/strict';
import test from 'node:test';
import {compareExamples} from './example-replay.mjs';

test('preserve an earlier pass and charge newly triggered retries', async () => {
  const first = {checks: ['pass','wrong'], full: false};
  const trade = {checks: ['wrong','pass'], full: true};
  const row = {id: 'a', examples: 2, models: {gpt4o: Array(10).fill(first), claude: Array(10).fill(trade)}};
  const {first: single, all} = await compareExamples([row]);
  assert.equal(single.gpt4o.mixed.calls, 1);
  assert.equal(all.gpt4o.mixed.calls, 2);
  assert.equal(all.gpt4o.mixed.solved, 0);
  assert.equal(all.gpt4o.mixed.thinnedCalls, 1);
  row.models.claude.fill({checks: ['pass','pass'], full:true});
  const fixed = (await compareExamples([row])).all.gpt4o;
  assert.equal(fixed.mixed.solved, 1);
  assert.equal(fixed.mixed.thinnedSolved, 0);
  assert.equal(fixed.mixed.allTriggerFirstAcceptSolved, 0);
});

test('budget thinning uses the observable number of anchor failures', async () => {
  const models = {gpt4o: Array.from({length: 10}, (_,i) => ({full: false, checks: [i < 4 ? 'wrong':'pass', 'wrong']})),
    claude: Array(10).fill({full: true, checks:['pass','pass']})};
  const result = await compareExamples([{id:'a', examples:2, models}]);
  assert.equal(result.all.gpt4o.retain, 0.4);
  assert.equal(result.all.gpt4o.mixed.thinnedSolved, 0.4);
  assert.equal(result.all.gpt4o.mixed.thinnedCalls, 1.4);
});

test('both panels reproduce the stored multi-example report', async () => {
  const {readFileSync} = await import('node:fs');
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const rows = read('./example-observations.jsonl').trimEnd().split('\n').map(s => JSON.parse(s));
  const report = JSON.parse(read('./example-results.json'));
  assert.equal(new Set(rows.map(row => row.id)).size, 80);
  for (const panel of ['original','disjoint']) {
    const selected = rows.filter(r => r.panel === panel);
    assert.equal(selected.length, 40);
    assert.deepEqual(await compareExamples(selected), report[panel]);
  }
  const baseline = JSON.parse(read('./results.json'));
  assert.deepEqual(report.original.first, baseline.transfer);
});
