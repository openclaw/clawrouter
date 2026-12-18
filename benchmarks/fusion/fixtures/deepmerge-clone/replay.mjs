import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {comparePolicies, digest} from './policies.mjs';

const [parent, revision, tapModules] = process.argv.slice(2);
assert.ok(parent && revision && process.argv.length <= 5, 'usage: node replay.mjs PARENT_DIR REVISION_DIR [TAP_NODE_MODULES]');
const fixture = fileURLToPath(new URL('.', import.meta.url));
const load = name => JSON.parse(readFileSync(join(fixture, name), 'utf8'));
const expected = load('results.json');
const draws = load('draws.json');
assert.equal(draws.length, expected.calls);
assert.equal(new Set(draws.map(draw => draw.id)).size, draws.length);
assert.equal(draws.reduce((sum, draw) => sum + draw.costMicros, 0), expected.physicalCostMicros);
const roots = {parent: resolve(parent), revision: resolve(revision)};
const source = {};
const env = {PATH: process.env.PATH};
if (tapModules) {
  env.NODE_PATH = resolve(tapModules);
  assert.equal(JSON.parse(readFileSync(join(env.NODE_PATH, 'tap/package.json'))).version, '16.3.10');
}

function run(args, cwd) {
  const child = spawnSync(process.execPath, args, {cwd, env, encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 * 1024});
  if (child.error) throw child.error;
  assert.equal(child.signal, null);
  assert.ok(child.status === 0 || child.status === 1, 'unexpected child exit');
  return child;
}

function packageResults(cwd, inputs) {
  const rows = {};
  for (const relative of Object.keys(inputs)) {
    if (!/^test\/[^/]+\.test\.js$/.test(relative)) continue;
    const child = run([relative], cwd);
    const tests = [...child.stdout.matchAll(/^(ok|not ok) (\d+)(?:\s|$)(.*)$/gm)];
    const plans = [...child.stdout.matchAll(/^1\.\.(\d+)\s*$/gm)];
    const complete = plans.length === 1 && Number(plans[0][1]) > 0 && tests.length === Number(plans[0][1]) &&
      tests.every((test, i) => Number(test[2]) === i + 1 && !/#\s*(?:SKIP|TODO)\b/i.test(test[3]));
    const topPassed = tests.filter(test => test[1] === 'ok').length;
    if (child.status === 0) assert.ok(complete && tests.length === topPassed, 'incomplete passing TAP');
    rows[relative.slice('test/'.length)] = {complete, passed: child.status === 0, topPassed, total: tests.length};
  }
  return Object.keys(rows).sort().map(name => {
    const {topPassed, total, complete, passed} = rows[name];
    return [topPassed, total, complete, passed];
  });
}

const scratch = mkdtempSync(join(tmpdir(), 'fusion-deepmerge-'));
try {
  for (const [key, root] of Object.entries(roots)) {
    source[key] = readFileSync(join(root, 'index.js'), 'utf8');
    assert.equal(digest(source[key]), expected.controlDigests[key]);
    if (!tapModules) continue;
    const dir = join(scratch, key === 'parent' ? 'original' : 'updated');
    for (const [file, checksum] of Object.entries(expected.suiteInputs[key])) {
      const input = join(root, file);
      assert.equal(digest(readFileSync(input)), checksum);
      mkdirSync(dirname(join(dir, file)), {recursive: true});
      copyFileSync(input, join(dir, file));
    }
  }
  const cache = new Map();
  function behavior(code, mode) {
    const key = digest(code) + '/' + mode;
    if (cache.has(key)) return cache.get(key);
    writeFileSync(join(scratch, 'index.js'), code);
    const child = run([join(fixture, 'behavior.cjs'), scratch, mode], scratch);
    let value;
    if (child.status === 0) {
      const groups = JSON.parse(child.stdout);
      value = Object.fromEntries(Object.entries(groups).map(([name, counts]) => [name, [counts.passed, counts.total]]));
    } else {
      assert.ok(child.stderr.includes(join(scratch, 'index.js')) && child.stderr.includes('Error'));
      value = child.stderr.includes('SyntaxError') ? 'SyntaxError' : 'RuntimeError';
    }
    cache.set(key, value);
    return value;
  }

  const visible = code => behavior(code, 'public').public?.[0] === 2;
  const {blocks, artifacts} = await comparePolicies(source.parent, draws, visible);
  const historical = expected.beforeSkippingUnchangedEdits;
  const module = readFileSync(new URL('../../../../scripts/fusion-verified-edit-union.mjs', import.meta.url));
  const compareBeforeFix = digest(module) === historical.moduleSha256;
  const reference = compareBeforeFix
    ? historical.blocks.map((row, i) => ({...row, router: expected.blocks[i].router}))
    : expected.blocks;
  assert.deepEqual(blocks, reference);
  console.log('Verifier calls per block: ' + blocks.map(block => block.union.checks).join(', '));
  for (const [name, code] of Object.entries(source)) artifacts.set(expected.controlDigests[name], code);
  assert.deepEqual([...artifacts.keys()].sort(), Object.keys(expected.scores).sort());
  for (const [key, code] of artifacts) {
    const scores = expected.scores[key];
    for (const mode of ['public', 'matrix']) assert.deepEqual(behavior(code, mode), scores[mode], key + '/' + mode);
    if (tapModules) for (const suite of ['original', 'updated']) {
      const dir = join(scratch, suite);
      writeFileSync(join(dir, 'index.js'), code);
      const inputs = expected.suiteInputs[suite === 'original' ? 'parent' : 'revision'];
      assert.deepEqual(packageResults(dir, inputs), scores[suite], key + '/' + suite);
    }
  }
  console.log(`Replayed ${draws.length} paid draws, ${blocks.length} paired comparisons, and ${artifacts.size} distinct sources including controls.`);
  console.log(tapModules ? 'Original and updated package suites matched.' : 'Checked the public and held-out cases. Package suites require the third argument.');
} finally {
  rmSync(scratch, {recursive: true, force: true});
}
