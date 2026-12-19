import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { anchoredSourceLines, applyAnchoredEdits } from '../../../../scripts/fusion-anchored-edits.mjs';
import { runEditUnionWorkflow } from '../../../../scripts/fusion-edit-union-workflow.mjs';

const [checkout, artifacts, python, methodsPath] = process.argv.slice(2);
const fixture = JSON.parse(readFileSync(new URL('./case.json', import.meta.url)));
const methods = JSON.parse(readFileSync(methodsPath));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const originals = Object.keys(fixture.digests).sort().map(path => ({ path, content: readFileSync(join(checkout, path), 'utf8') }));
const task = { editPaths: originals.map(f => f.path) };
const source = new Map(originals.map(f => [f.path, f.content]));
for (const file of originals) assert.equal(sha(file.content), fixture.digests[file.path]);
const actors = Object.fromEntries(Object.entries(fixture.actors).map(([id, actor]) => {
  const edits = actor.edits.map(({ path, start, end, replace }) => {
    const search = anchoredSourceLines(source.get(path)).slice(start - 1, end).join('');
    if (replace && search.endsWith('\n') && !replace.endsWith('\n')) replace += '\n';
    return { path, search, startLine: start, replace };
  });
  if (actor.disposition === 'unchanged') {
    assert.deepEqual(applyAnchoredEdits(task, originals, fixture.digests, edits), originals);
    return [id, { ...actor, edits: null }];
  }
  assert.equal(actor.disposition, 'applied');
  return [id, { ...actor, edits }];
}));
const apply = edits => edits?.length ? applyAnchoredEdits(task, originals, fixture.digests, edits) : originals;
const programs = new Map([['parent', originals]]);
for (const [id, actor] of Object.entries(actors)) programs.set(id, apply(actor.edits));

// Transfer only the insertion immediately before the matching window return. Keep each backend's own return.
const spark = methods.spark, duck = methods.duck;
const before = anchoredSourceLines(source.get(spark.path));
const after = anchoredSourceLines(programs.get('spark_astra').find(f => f.path === spark.path).content);
const pos = spark.line - 1, added = after.length - before.length;
assert.ok(added > 0);
assert.deepEqual(after.slice(0, pos), before.slice(0, pos));
assert.deepEqual(after.slice(pos + added), before.slice(pos));
const search = anchoredSourceLines(source.get(duck.path))[duck.line - 1];
const transferred = { path: duck.path, startLine: duck.line, search, replace: after.slice(pos, pos + added).join('') + search };
actors.transfer = { ...actors.spark_astra, edits: [...actors.spark_astra.edits, transferred] };
programs.set('transfer', apply(actors.transfer.edits));
programs.set('spark_plus_interval', apply([...actors.spark_astra.edits, ...actors.interval_astra.edits]));

const cached = new Map();
function observe(files, engine, scope) {
  const relevant = files.filter(f => f.path.includes(engine === 'spark' ? '/_spark_like/' : '/_duckdb/'));
  const key = [engine, scope, ...relevant.map(f => sha(f.content))].join('/');
  if (!cached.has(key)) {
    for (const file of files) writeFileSync(join(checkout, file.path), file.content);
    const raw = execFileSync(python, ['-I', '-B', join(import.meta.dirname, 'probe.py'), checkout, engine, scope], {
      encoding: 'utf8', timeout: 120000, env: { ...process.env, SPARK_LOCAL_IP: '127.0.0.1', PYSPARK_PYTHON: python },
    });
    const rows = JSON.parse(raw);
    assert.equal(Object.keys(rows).length, scope === 'public' ? 4 : engine === 'spark' ? 8 : 6);
    cached.set(key, rows);
  }
  return cached.get(key);
}
const policies = {};
async function select(name, ids, engines) {
  const models = ids.map(id => ({ id, model: actors[id].model, maxCostMicros: actors[id].costMicros }));
  const result = await runEditUnionWorkflow({ task, originals, expectedDigests: fixture.digests, models,
    budgetMicros: models.reduce((n, v) => n + v.maxCostMicros, 0), tryCandidatePairsWithoutBase: true, maxVerifications: 6,
    invoke: ({ id, maxCostMicros }) => ({ edits: actors[id].edits, costMicros: maxCostMicros }),
    verify: ({ files }) => engines.every(engine => Object.values(observe(files, engine, 'public')).every(v => v.passed)),
  });
  if (result.files) programs.set(name, result.files);
  policies[name] = { accepted: !!result.files, contributors: result.contributors, checks: result.checks, costMicros: result.costMicros };
}
await select('initial', ['spark_astra', 'spark_deepseek'], ['spark']);
for (const id of ['interval_independent', 'interval_deepseek', 'interval_astra']) {
  await select('joined_' + id, ['transfer', id], ['spark', 'duck']);
}
await select('whole_control', ['whole_astra'], ['spark', 'duck']);
// Seal the chosen materialized sources before running wider checks or using release labels.
const digests = {};
mkdirSync(artifacts, { recursive: true });
for (const [id, files] of programs) {
  digests[id] = Object.fromEntries(files.map(file => [file.path, sha(file.content)]));
  for (const file of files) writeFileSync(join(artifacts, sha(file.content)), file.content);
}
writeFileSync(join(artifacts, 'selection.json'), JSON.stringify({ policies, digests }));
const scores = {};
for (const [id, files] of programs) {
  scores[id] = Object.fromEntries(['spark', 'duck'].map(engine => [engine,
    Object.values(observe(files, engine, 'all')).filter(result => result.passed).length]));
}
console.log(JSON.stringify({ policies, digests, scores }));
