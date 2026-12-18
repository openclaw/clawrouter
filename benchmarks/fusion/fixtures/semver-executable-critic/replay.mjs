import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {applyPatch, digest} from './patch.mjs';
import {qualify, selectRevision} from './witness.mjs';

const folder = fileURLToPath(new URL('.', import.meta.url));
const study = JSON.parse(readFileSync(join(folder, 'study.json')));
const args = process.argv.slice(2);
const compose = args.at(-1) === '--compose';
const followUp = compose || args.at(-1) === '--follow-up';
if (followUp) args.pop();
assert.equal(args.length, 2, 'usage: node replay.mjs EXPORTED_TREES TAP_NODE_MODULES [--follow-up|--compose]');
const exportsDir = resolve(process.argv[2]);
const modules = resolve(process.argv[3]);
assert.equal(JSON.parse(readFileSync(join(modules, 'tap/package.json'))).version, '16.3.10');

function treeDigest(root) {
  const files = [];
  function walk(dir) {
    for (const entry of readdirSync(join(root, dir), {withFileTypes: true})) {
      const relative = dir ? dir + '/' + entry.name : entry.name;
      if (entry.isDirectory()) walk(relative);
      else {
        assert.ok(entry.isFile(), 'unexpected archive entry ' + relative);
        files.push(relative);
      }
    }
  }
  walk('');
  return digest(files.sort().map(file => file + '\0' + digest(readFileSync(join(root, file))) + '\n').join(''));
}

function hiddenCases(task) {
  const versions = task === 'truncate'
    ? ['2.1.3-rc.8+local', '0.0.1', '5.0.0+build', '11.7.4-beta.2', 'v1.2.3', 'bad']
    : ['2.1.3-rc.8+local', '0.0.1', '5.0.0+build', '11.7.4-beta.2', '0.0.0-0', 'v1.2.3-rc.0'];
  const levels = task === 'truncate'
    ? ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease', 'unknown']
    : ['release', 'patch', 'prerelease'];
  const entries = task === 'truncate' ? ['root', 'direct', 'rootObject', 'directObject']
    : ['root', 'direct', 'rootObject', 'instance', 'raw', 'cli', 'cliLong'];
  const cases = [];
  for (const entry of entries) for (const version of versions) for (const level of levels) {
    cases.push({entry, version, level});
  }
  if (task === 'release') cases.push({entry: 'help', version: '1.0.0', level: 'release'});
  return cases;
}

function run(root, task, cases, suites, repeat = false) {
  const child = spawnSync(process.execPath, [join(folder, 'evaluate.cjs'), root], {
    cwd: root, env: {PATH: process.env.PATH, NODE_PATH: modules, TAP_DISABLE_COVERAGE: '1'},
    input: JSON.stringify({task, cases, suites, repeat}), encoding: 'utf8', timeout: 90000,
  });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

function summary(run, expected) {
  assert.equal(run.observed.length, expected.length);
  const bits = run.observed.map((value, i) => Number(value === expected[i])).join('');
  return {matched: bits.split('1').length - 1, verdictSha256: digest(bits), suites: run.suites};
}

const requested = new Set();
const policies = new Map(study.policies.map(p => [p.task + '/' + p.critic, p]));
assert.equal(policies.size, study.policies.length);
const scratch = mkdtempSync(join(tmpdir(), 'fusion-executable-critic-'));
try {
  for (const [task, setup] of Object.entries(study.tasks)) {
    const parent = join(exportsDir, setup.parent);
    const reference = join(exportsDir, setup.reference);
    assert.equal(treeDigest(parent), setup.originalTree);
    assert.equal(treeDigest(reference), setup.updatedTree);
    const added = task === 'truncate' ? 'functions/truncate.js' : null;
    const originals = Object.fromEntries(setup.paths.filter(p => p !== added)
      .map(p => [p, readFileSync(join(parent, p), 'utf8')]));
    const hidden = hiddenCases(task);
    assert.equal(hidden.length, setup.total);
    const taskRoot = join(scratch, task);
    cpSync(parent, taskRoot, {recursive: true});
    const heldRoot = join(scratch, task + '-heldout');
    cpSync(parent, heldRoot, {recursive: true});
    cpSync(join(reference, 'test'), join(heldRoot, 'test'), {recursive: true});
    const target = run(reference, task, hidden, setup.focusedSuites);
    assert.equal(digest(JSON.stringify(target.observed)), setup.targetDigest);
    assert.deepEqual(summary(target, target.observed), setup.controls.reference);
    assert.deepEqual(summary(run(heldRoot, task, hidden, setup.focusedSuites), target.observed), setup.controls.parent);

    function install(root, patch) {
      if (added) rmSync(join(root, added), {force: true});
      const files = applyPatch(originals, patch, added);
      for (const [file, code] of Object.entries(files)) writeFileSync(join(root, file), code);
      return Object.fromEntries(Object.entries(files).map(([p, code]) => [p, digest(code)]));
    }
    function gate(row, tests, repeat) {
      assert.deepEqual(install(taskRoot, row.patch), row.hashes);
      const measured = run(taskRoot, task, [...setup.public, ...tests], ['inc'], repeat);
      const actual = measured.observed.slice(1);
      const repeatActual = measured.repeat?.slice(1) ?? [];
      return {publicPass: measured.observed[0] === (task === 'truncate' ? '1.2.0' : '1.2.3'),
        regression: measured.suites.inc.pass, publicObserved: measured.observed[0], actual,
        observed: actual.map((value, i) => value === tests[i].expected),
        repeat: repeatActual.map((value, i) => value === tests[i].expected), repeatActual};
    }
    function checkHidden(row) {
      assert.deepEqual(install(heldRoot, row.patch), row.hashes);
      assert.deepEqual(summary(run(heldRoot, task, hidden, setup.focusedSuites), target.observed), row.heldout);
    }
    function call(kind, model) {
      const id = [task, kind, model].join('-');
      requested.add(id);
      return study.calls[id];
    }
    for (const model of Object.keys(study.models)) {
      const row = call('draft', model);
      assert.equal(row.who, model);
      assert.deepEqual(gate(row, [], false), row.public);
      checkHidden(row);
    }
    const draft = study.calls[task + '-draft-sol'];
    for (const critic of Object.keys(study.models)) {
      const review = call('review', critic);
      const revision = call('revise', critic);
      assert.equal(review.who, critic);
      assert.equal(revision.who, 'sol');
      const tests = qualify(task, review.proposals);
      assert.deepEqual(tests, review.qualified);
      const before = gate(draft, tests, true);
      const after = gate(revision, tests, true);
      assert.deepEqual(before, review.draft);
      assert.deepEqual(after, revision.public);
      checkHidden(revision);
      const policy = policies.get(task + '/' + critic);
      assert.deepEqual([policy.draft, policy.review, policy.revision], [draft.id, review.id, revision.id]);
      assert.equal(policy.gated, selectRevision(before, after) ? revision.id : draft.id);
      assert.equal(policy.unconditional, after.publicPass && after.regression ? revision.id : draft.id);
      assert.equal(policy.pathCostMicros, draft.costMicros + review.costMicros + revision.costMicros);
    }
    if (followUp) {
      const {verifyFollowUp} = await import('./follow-up/verify.mjs');
      const grade = (row, cases) => {
        assert.deepEqual(install(heldRoot, row.patch), row.hashes);
        return run(heldRoot, task, cases, setup.focusedSuites);
      };
      const controlHashes = task === 'release' ? {
        'classes/semver.js': digest(readFileSync(join(reference, 'classes/semver.js'))),
        'bin/semver.js': digest(readFileSync(join(parent, 'bin/semver.js'))),
      } : null;
      await verifyFollowUp({task, draft, compose, controlHashes, primary: study.calls, hidden,
        gate, grade, targetFor: cases => run(reference, task, cases, setup.focusedSuites).observed});
    }
    console.log(task + ': both solo patches and both review paths matched.');
  }
  assert.equal(policies.size, Object.keys(study.tasks).length * Object.keys(study.models).length);
  assert.deepEqual(requested, new Set(Object.keys(study.calls)));
  assert.equal(Object.values(study.calls).reduce((total, call) => total + call.costMicros, 0), study.physicalCostMicros);
} finally {
  rmSync(scratch, {recursive: true, force: true});
}
