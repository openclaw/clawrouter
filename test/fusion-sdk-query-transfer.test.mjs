import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const dir = new URL('../benchmarks/fusion/fixtures/jmespath-jq-migration/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, dir)));
test('SDK expressions and compared controls are disjoint by service across splits', () => {
  const panel = read('sdk-panel.json');
  assert.equal(panel.length, 291);
  assert.equal(panel.filter((r) => r.control).length, 128);
  assert.equal(new Set(panel.map((r) => r.id)).size, panel.length);
  const services = new Map();
  for (const row of panel) {
    assert.ok(row.cases.public === 4 && row.cases.shape >= 3 && row.cases.drift >= 4);
    assert.ok(!services.has(row.service) || services.get(row.service) === row.split);
    services.set(row.service, row.split);
  }
  assert.equal(services.size, 154);
});
test('all serving routes replay from the public SDK verdicts', () => {
  const measured = JSON.parse(execFileSync('python3', ['-B', fileURLToPath(new URL('sdk_score.py', dir))]));
  assert.deepEqual(measured, read('sdk-results.json'));
  for (const gate of ['examples', 'stress']) {
    const r = measured.matched[gate], novel = measured.matchedNovelHeld[gate];
    for (const [name, value] of Object.entries(r)) {
      if (name === 'pairedCorrect') continue;
      assert.equal(value.correct + value.wrong + value.abstained, 128);
      assert.equal(value.calls, novel[name].calls);
      assert.equal(value.abstained, novel[name].abstained);
      if (name.endsWith('ThenDirect')) assert.equal(value.calls + value.servedByLibrary, 128);
    }
    for (const [label, paired] of Object.entries(r.pairedCorrect)) {
      const [left, right] = label.split('-vs-');
      assert.equal(paired.wins.length - paired.losses.length, r[left].correct - r[right].correct);
    }
  }
});
