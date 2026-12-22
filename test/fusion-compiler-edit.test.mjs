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
  const result = await measure(
    edits,
    grades,
    base,
    read('compiler-resolved.json'),
    read('resolved-grades.json'),
    read('compiler-informed.json'),
    read('delivery-probe-grades.json'),
  );
  assert.deepEqual(result, read('edit-results.json'));
  for (const r of Object.values(result.panels)) {
    for (const mode of [r.examples, r.stress]) {
      for (const s of [mode.caller, mode.compiledThenDirect, mode.directOnly].filter(Boolean)) {
        assert.equal(s.full + s.wrongAmongDelivered, s.delivered);
        assert.equal(s.delivered + s.abstained, r.queries);
      }
    }
    for (const s of Object.values(r.edits)) {
      assert.equal(s.checkedFull, r.parentFull + s.checkedGains.length);
      assert.deepEqual(s.checkedLosses, []);
    }
  }
});
