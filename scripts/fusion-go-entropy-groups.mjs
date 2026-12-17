import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {anchoredSourceLines} from './fusion-anchored-edits.mjs';
import {parseGoTestRun} from './fusion-go-qualification.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const identity = (pkg, name) => JSON.stringify([pkg, name]);
const name = value => typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\r\n\0]/.test(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const entropy = {
  Rand: /^[A-Za-z0-9]{8}(?:#\d+)?$/,
  RandId: /^(?:[a-f0-9]{16}|[A-Za-z0-9]{8})(?:#\d+)?$/,
};

export function normalizeGoEntropyGroups({run, contract, files}) {
  assert.equal(contract?.schema, 'fusion.go-entropy-source-contract.v1', 'invalid_entropy_contract');
  assert.ok(Array.isArray(contract.sources) && integer(contract.sources.length, 1, 256)
    && Array.isArray(contract.groups) && integer(contract.groups.length, 1, 256), 'invalid_entropy_contract');
  const {sha256, ...payload} = contract;
  assert.equal(hash(JSON.stringify(payload)), sha256, 'entropy_contract_hash_mismatch');
  assert.ok(files && typeof files === 'object' && !Array.isArray(files), 'invalid_entropy_sources');
  const sources = new Map();
  for (const source of contract.sources) {
    assert.ok(name(source.path) && !/[\\:]/.test(source.path)
      && source.path.split('/').every(part => part && !['.', '..', '.git'].includes(part))
      && !sources.has(source.path) && /^[a-f0-9]{64}$/.test(source.sha256)
      && Object.hasOwn(files, source.path) && typeof files[source.path] === 'string'
      && Buffer.byteLength(files[source.path]) <= 1048576, 'invalid_entropy_source');
    assert.equal(hash(files[source.path]), source.sha256, 'entropy_source_hash_mismatch');
    sources.set(source.path, anchoredSourceLines(files[source.path]).length);
  }

  const parsed = parseGoTestRun(run?.stdout, run?.exitCode);
  assert.ok([0, 1].includes(parsed.exitCode) && parsed.complete && parsed.interrupted.length === 0,
    'incomplete_entropy_run');
  const passes = new Set(parsed.passed.map(test => identity(test.package, test.test)));
  const declared = new Map();
  let total = 0;
  for (const group of contract.groups) {
    const key = identity(group.package, group.parent);
    assert.ok(name(group.package) && name(group.parent) && !group.parent.includes('/')
      && !declared.has(key) && Array.isArray(group.sites) && integer(group.sites.length, 1, 128),
    'invalid_entropy_group');
    let lastLine = 0, expected = 0;
    const file = group.sites[0].file;
    for (const site of group.sites) {
      assert.ok(site.file === file && sources.has(site.file)
        && integer(site.line, lastLine + 1, sources.get(site.file))
        && integer(site.count, 1, 1000) && Object.hasOwn(entropy, site.kind), 'invalid_entropy_site');
      lastLine = site.line;
      expected += site.count;
    }
    total += expected;
    assert.ok(total <= 10000, 'entropy_child_limit');
    assert.ok(passes.has(key), 'entropy_parent_not_passing');
    const children = [...parsed.passed, ...parsed.failed, ...parsed.skipped]
      .filter(test => test.package === group.package && test.test.startsWith(group.parent + '/'));
    assert.ok(children.every(test => !test.test.slice(group.parent.length + 1).includes('/')
      && passes.has(identity(test.package, test.test))), 'entropy_child_not_passing');
    assert.equal(children.length, expected, 'entropy_child_count_mismatch');
    declared.set(key, {...group, expected, index: 0});
  }

  const mapping = new Map();
  const lines = run.stdout.split('\n');
  for (const line of lines) {
    if (!line.trimStart().startsWith('{')) continue;
    const event = JSON.parse(line);
    if (event.Action !== 'run' || typeof event.Test !== 'string' || !event.Test.includes('/')) continue;
    const parent = event.Test.slice(0, event.Test.indexOf('/'));
    const group = declared.get(identity(event.Package, parent));
    if (!group) continue;
    let offset = group.index, site;
    for (const entry of group.sites) {
      if (offset < entry.count) { site = entry; break; }
      offset -= entry.count;
    }
    const label = event.Test.slice(parent.length + 1);
    assert.ok(site && entropy[site.kind].test(label), 'unproven_entropy_label');
    const key = identity(event.Package, event.Test);
    assert.ok(!mapping.has(key), 'duplicate_entropy_child');
    mapping.set(key, parent + '/@entropy_' + site.line + '_' + (offset + 1));
    group.index++;
  }
  for (const group of declared.values()) assert.equal(group.index, group.expected, 'entropy_run_count_mismatch');
  const normalized = lines.map(line => {
    if (!line.trimStart().startsWith('{')) return line;
    const event = JSON.parse(line);
    const replacement = mapping.get(identity(event.Package, event.Test));
    if (replacement) event.Test = replacement;
    return JSON.stringify(event);
  }).join('\n');
  const final = parseGoTestRun(normalized, run.exitCode);
  assert.equal(final.passed.length, parsed.passed.length);
  assert.deepEqual(final.failed, parsed.failed);
  assert.deepEqual(final.skipped, parsed.skipped);
  assert.deepEqual(final.packageResults, parsed.packageResults);
  return {
    run: {stdout: normalized, exitCode: run.exitCode},
    rawSha256: hash(run.stdout), normalizedSha256: hash(normalized), contractSha256: sha256,
    groups: declared.size, children: mapping.size, sourceSemantics: 'caller-audited-source-contract',
  };
}
