import assert from 'node:assert/strict';

export function combineVisibleStages(stages) {
  assert.ok(Array.isArray(stages) && stages.length === 2);
  const original = stages.find(stage => stage.id === 'original');
  const visible = stages.find(stage => stage.id === 'public');
  assert.ok(original && visible && visible.hidden !== true, 'invalid_visible_stages');
  const files = new Map(), names = new Set(), expectedPaths = new Set(), skipped = new Set();
  for (const stage of [original, visible]) {
    assert.ok(stage.files.length > 0 && stage.names.length > 0);
    for (const file of stage.files) {
      assert.ok(typeof file.path === 'string' && typeof file.content === 'string');
      if (files.has(file.path)) assert.equal(files.get(file.path).content, file.content, 'conflicting_visible_source');
      else files.set(file.path, {...file});
    }
    for (const name of stage.names) {
      assert.ok(!names.has(name), 'duplicate_visible_test');
      names.add(name);
    }
    for (const path of stage.expectedPaths) expectedPaths.add(path);
    for (const name of stage.expectedSkippedTests ?? []) skipped.add(name);
  }
  assert.ok([...expectedPaths].every(path => files.has(path)), 'missing_visible_source');
  return {id: 'combined-visible', files: [...files.values()], names: [...names],
    expectedPaths: [...expectedPaths], expectedSkippedTests: [...skipped]};
}
