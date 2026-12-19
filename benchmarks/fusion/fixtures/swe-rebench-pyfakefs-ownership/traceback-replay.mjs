import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {resolveLineEdits} from '../../../../scripts/fusion-line-edits.mjs';
import {SourceDiscovery} from '../../../../scripts/fusion-source-discovery.mjs';
import {createDiscoveryRepairPlan} from '../../../../scripts/fusion-discovery-handoff.mjs';
import {locatePythonDiagnostic} from '../../../../scripts/fusion-python-diagnostic-windows.mjs';

assert.equal(process.argv.length, 3, 'supply the pinned pyfakefs checkout path');
const root = resolve(process.argv[2]);
const run = JSON.parse(readFileSync(new URL('./run.json', import.meta.url)));
const files = readdirSync(join(root, 'pyfakefs'), {withFileTypes: true})
  .filter(entry => entry.isFile() && entry.name.endsWith('.py'))
  .map(entry => {
    const path = 'pyfakefs/' + entry.name;
    return {path, content: readFileSync(join(root, path), 'utf8')};
  });
const policy = {sourceRevision: run.base_commit, files};
const manifest = new SourceDiscovery(policy).receipt().sourceManifestSha256;
assert.equal(manifest, 'e33d89dba052aed7945bd7189873809e724e3ff068d389c9b472f8fa3b986031');
const probe = fileURLToPath(new URL('./ownership_probe.py', import.meta.url));
const observations = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-I', '-B', probe, root], {timeout: 30000}));
const failing = Object.entries(observations).filter(([, row]) => !isDeepStrictEqual(row.actual, row.expected));
const edits = JSON.parse(readFileSync(new URL('./trace-edits.json', import.meta.url)));
const results = [];
for (const [name, {actual}] of failing) {
  assert.equal(actual.error, 'AssertionError');
  assert.equal(actual.message, '');
  const options = {...policy, message: actual.message, maxLines: 44};
  assert.equal(locatePythonDiagnostic(options).reason, 'no_match');
  const traced = locatePythonDiagnostic({...options, frames: actual.frames});
  assert.equal(traced.reason, 'matched');
  const selection = new SourceDiscovery(policy).execute({action: 'select', editPaths: traced.paths, selectors: traced.selectors});
  const plan = createDiscoveryRepairPlan({...policy, selection, workerModel: 'fixture/writer'});
  const totalLines = selection.sourceWindows.reduce((sum, w) => sum + w.endLine - w.startLine + 1, 0);
  assert.equal(totalLines, 44);
  const reachableEdits = edits.filter(edit => plan.workers.some(worker => worker.path === edit.path
    && worker.sourceWindows.some(w => w.startLine <= edit.startLine && edit.endLine <= w.endLine))).length;
  if (reachableEdits === edits.length) {
    const revised = resolveLineEdits({...plan, edits, preserveLineBoundaries: true});
    for (const file of revised.files) {
      assert.equal(createHash('sha256').update(file.content).digest('hex'), run.source_sha256.trace[file.path]);
    }
  }
  results.push({name, selectors: traced.selectors, reachableEdits});
}
assert.equal(Object.keys(observations).length, 16);
assert.equal(results.length, 8);
assert.equal(results.filter(row => row.reachableEdits === edits.length).length, 6);
console.log(JSON.stringify(results, null, 2));
