import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {diverseFixture,diverseInstructions} from '../scripts/fusion-diverse-tasks.mjs';
for (const label of ['humanize', 'ordered-map']) {
  test(`${label} fixtures bind names, split and expected outcome digest`, () => {
    const visible = diverseFixture(label), hidden = diverseFixture(label, true);
    assert.ok(diverseInstructions[label].includes(label === 'humanize' ? 'ParseBytesExact' : 'MoveBefore'));
    for (const fixture of [visible, hidden]) {
      assert.equal(fixture.count, fixture.caseNames.length);
      assert.equal(new Set(fixture.caseNames).size, fixture.count);
      assert.equal(fixture.expectedSha256, createHash('sha256').update(JSON.stringify(fixture.caseNames.map(() => true))).digest('hex'));
      assert.ok(fixture.content.includes(`func ${fixture.name}(t *testing.T)`));
    }
    assert.notEqual(visible.path, hidden.path);
    assert.notEqual(visible.name, hidden.name);
    if (label === 'ordered-map') {
      assert.ok(visible.content.includes('fusionMappublicSeed'));
      assert.ok(hidden.content.includes('fusionMaphiddenSeed'));
      assert.ok(!hidden.content.includes('fusionMappublicSeed'));
    }
  });
}
test('unknown task labels fail closed', () => assert.throws(() => diverseFixture('unknown')));
