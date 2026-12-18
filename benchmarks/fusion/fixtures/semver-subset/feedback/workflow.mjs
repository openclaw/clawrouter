import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runEditUnionWorkflow} from '../../../../../scripts/fusion-edit-union-workflow.mjs';
import {resolveLineEdits} from '../../../../../scripts/fusion-line-edits.mjs';

const upstream = resolve(process.argv[2]);
const path = 'ranges/subset.js';
const task = {editPaths: [path]};
const originals = [{path, content: readFileSync(join(upstream, path), 'utf8')}];
const hash = content => createHash('sha256').update(content).digest('hex');
const expectedDigests = {[path]: hash(originals[0].content)};
const manifest = JSON.parse(readFileSync(new URL('../results.json', import.meta.url)));
assert.equal(expectedDigests[path], manifest.controls.parent);
const donors = JSON.parse(readFileSync(new URL('line-edits.json', import.meta.url)));
const models = donors.map(({id, model, costMicros}) => ({id, model, maxCostMicros: costMicros}));
const report = JSON.parse(readFileSync(new URL('results.json', import.meta.url)));
const expected = report.merges.find(merge => merge.id === 'two-luna');
const probe = fileURLToPath(new URL('examples.cjs', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'fusion-subset-workflow-'));
try {
  for (const dir of ['classes', 'functions', 'internal', 'ranges']) {
    cpSync(join(upstream, dir), join(tmp, dir), {recursive: true});
  }
  for (const gates of [2, 3]) {
    const result = await runEditUnionWorkflow({
      task, originals, expectedDigests, models, budgetMicros: expected.pathUsdMicros,
      maxVerifications: 3, tryUnionWithoutBase: true,
      invoke: async ({id}) => {
        const donor = donors.find(row => row.id === id);
        const {edits} = resolveLineEdits({task, originals, expectedDigests, edits: donor.edits, preserveLineBoundaries: true});
        return {edits, costMicros: donor.costMicros};
      },
      verify: async ({files}) => {
        writeFileSync(join(tmp, path), files[0].content);
        const checks = JSON.parse(execFileSync(process.execPath, [probe, tmp], {env: {PATH: process.env.PATH}, timeout: 10000}));
        return checks.slice(0, gates).every(Boolean);
      },
    });
    assert.equal(result.checks, 3);
    assert.equal(result.costMicros, expected.pathUsdMicros);
    assert.ok(result.verifiedCandidates.every(candidate => !candidate.passed));
    if (gates === 2) {
      assert.equal(result.unionAttempt.status, 'accepted');
      assert.deepEqual(result.contributors, expected.calls);
      assert.equal(hash(result.files[0].content), expected.sha256);
    } else {
      assert.equal(result.unionAttempt.status, 'verification-failed');
      assert.equal(result.files, null);
    }
    console.log(`${gates} examples: ${result.unionAttempt.status}`);
  }
} finally {
  rmSync(tmp, {recursive: true, force: true});
}
