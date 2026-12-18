import assert from 'node:assert/strict';
import {resolveLineEdits} from '../../../../../scripts/fusion-line-edits.mjs';
import {digest} from '../policies.mjs';

export function reconstructRepairs(report, seed, parent, artifacts) {
  assert.equal(report.draws.length, 4);
  assert.equal(new Set(report.draws.map(draw => draw.id)).size, 4);
  assert.equal(report.draws.reduce((sum, draw) => sum + draw.costMicros, 0), report.physicalCostMicros);
  const starting = {parent, seed: artifacts.get(seed.sha256)};
  assert.equal(digest(starting.seed), seed.sha256);
  for (const draw of report.draws) {
    assert.ok(Object.hasOwn(starting, draw.view));
    const content = starting[draw.view];
    assert.equal(draw.pathCostMicros, draw.costMicros + (draw.view === 'seed' ? seed.costMicros : 0));
    if (draw.edits === null) {
      assert.equal(draw.sha256, null);
      assert.equal(draw.visible, false);
      continue;
    }
    const path = 'index.js';
    const {files} = resolveLineEdits({task: {editPaths: [path]}, originals: [{path, content}],
      expectedDigests: {[path]: digest(content)}, edits: draw.edits, preserveLineBoundaries: true});
    assert.equal(digest(files[0].content), draw.sha256);
    artifacts.set(draw.sha256, files[0].content);
  }
}
