import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runEditUnionWorkflow} from '../../../../scripts/fusion-edit-union-workflow.mjs';
import {resolveLineEdits} from '../../../../scripts/fusion-line-edits.mjs';

export const digest = text => createHash('sha256').update(text).digest('hex');

export async function comparePolicies(original, draws, verify) {
  const path = 'index.js';
  const task = {editPaths: [path]};
  const originals = [{path, content: original}];
  const expectedDigests = {[path]: digest(original)};
  const artifacts = new Map();
  const generated = new Map();
  for (const draw of draws) {
    if (draw.edits === null) {
      assert.equal(draw.sha256, null);
      assert.equal(draw.visible, false);
      continue;
    }
    const candidate = resolveLineEdits({task, originals, expectedDigests, edits: draw.edits, preserveLineBoundaries: true});
    const code = candidate.files[0].content;
    assert.equal(digest(code), draw.sha256);
    assert.equal(await verify(code), draw.visible);
    generated.set(draw.id, candidate.edits);
    artifacts.set(draw.sha256, code);
  }

  const blocks = [];
  for (const block of ['a', 'b']) {
    const pool = ['mistral', 'luna'].map(short => draws.find(draw => draw.id === short + '-from-' + block));
    assert.ok(pool.every(Boolean));
    const costMicros = pool.reduce((total, draw) => total + draw.costMicros, 0);
    // Stable sort keeps Mistral first on a price tie.
    const route = pool.filter(draw => draw.visible).sort((a, b) => a.costMicros - b.costMicros)[0];
    const union = await runEditUnionWorkflow({
      task, originals, expectedDigests,
      models: pool.map(({id, model, costMicros}) => ({id, model, maxCostMicros: costMicros})),
      budgetMicros: costMicros, maxVerifications: 8, tryUnionWithoutBase: true,
      invoke: async ({id}) => ({
        edits: generated.get(id) ?? null,
        costMicros: pool.find(draw => draw.id === id).costMicros,
      }),
      verify: ({files}) => verify(files[0].content),
    });
    assert.equal(union.costMicros, costMicros);
    const code = union.files?.[0].content;
    const sha256 = code === undefined ? null : digest(code);
    if (code !== undefined) artifacts.set(sha256, code);
    blocks.push({
      block, costMicros, router: {chosen: route?.id ?? null, sha256: route?.sha256 ?? null},
      union: {sha256, contributors: union.contributors, checks: union.checks, decisions: union.decisions,
        unionAttempt: union.unionAttempt?.status ?? null},
    });
  }
  return {blocks, artifacts};
}
