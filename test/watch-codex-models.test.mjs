import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRelease, compareModels } from '../scripts/watch-codex-models.mjs';

const model = { slug: 'example', prefer_websockets: false, shell_type: 'unified_exec' };
const baseline = { models: [model, { slug: 'older' }] };

test('reports additions, removals and changed capability names, not descriptions', () => {
  const next = { models: [{ slug: 'new' }, { ...model, shell_type: 'other', service_tiers: ['fast'] }] };
  assert.deepEqual(compareModels(baseline, next), ['example: shell_type, service_tiers', 'new: added', 'older: removed']);
  assert.deepEqual(compareModels(baseline, { models: [{ slug: 'older' }, { ...model, description: 'updated' }] }), []);
});

test('missing or ambiguous inputs cannot give a green comparison', async () => {
  for (const models of [null, [], [model, model], [{ slug: 'bad\nname' }]]) {
    assert.throws(() => compareModels(baseline, { models }));
  }
  await assert.rejects(checkRelease(async () => ({ tag_name: 'main' })), /release tag/);
});

test('checks the two tagged catalogs even when the new release has no tracked changes', async () => {
  const seen = [];
  const result = await checkRelease(async url => {
    seen.push(url);
    return url.endsWith('/latest') ? { tag_name: 'rust-v1.0.1' } : baseline;
  }, 'rust-v1.0.0');
  assert.deepEqual(result.changes, []);
  assert.ok(seen[1].endsWith('/rust-v1.0.0/codex-rs/models-manager/models.json'));
  assert.ok(seen[2].endsWith('/rust-v1.0.1/codex-rs/models-manager/models.json'));
});
