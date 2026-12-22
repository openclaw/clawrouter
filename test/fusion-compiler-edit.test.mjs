import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { measure } from '../benchmarks/fusion/fixtures/jmespath-jq-migration/edit-score.mjs';

test('merged compiler edits and checked caller reproduce the published outcomes', async () => {
  const read = (name) =>
    JSON.parse(
      readFileSync(new URL('../benchmarks/fusion/fixtures/jmespath-jq-migration/' + name, import.meta.url)),
    );
  const edits = read('compiler-edits.json'),
    grades = read('edit-grades.json'),
    base = read('compiler-grades.json');
  const result = await measure(edits, grades, base);
  assert.deepEqual(result, read('edit-results.json'));
  for (const r of Object.values(result.panels)) {
    assert.equal(r.caller.full + r.caller.wrongAmongDelivered, r.caller.delivered);
    assert.equal(r.caller.delivered + r.caller.abstained, r.queries);
    for (const s of Object.values(r.edits)) {
      assert.equal(s.checkedFull, r.parentFull + s.checkedGains.length);
      assert.deepEqual(s.checkedLosses, []);
    }
  }
});
