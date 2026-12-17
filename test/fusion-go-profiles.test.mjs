import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {entropyContractForPhase, prepareGoTestRun, resolveGoProfile} from '../scripts/fusion-go-profiles.mjs';
import {parseGoTestRun} from '../scripts/fusion-go-qualification.mjs';
import {validateCandidateManifest} from '../scripts/fusion-hosted-go-candidates.mjs';

test('profile selection defaults to trace and rejects unknown paths', () => {
  assert.equal(resolveGoProfile().configFile, 'go-zero-hosted-qualification.json');
  assert.equal(resolveGoProfile('mapping').configFile, 'go-zero-options-qualification.json');
  for (const value of ['../mapping', 'unknown', null, {}, '__proto__']) assert.throws(() => resolveGoProfile(value), /invalid_go_profile/);
});

test('mapping profile binds its independent probe, source groups and sealed candidate', async () => {
  const read = path => readFile(new URL('../' + path, import.meta.url));
  const config = JSON.parse(await read('benchmarks/fusion/go-zero-options-qualification.json'));
  assert.equal(config.instanceId, 'zeromicro__go-zero-1969');
  assert.equal(config.goVersion, '1.17.5');
  assert.equal(config.goArchiveSha256, 'bd78114b0d441b029c8fe0341f4910370925a4d270a6a590668840675b0c653e');
  assert.equal(config.requiredRegressions.length, 1);
  assert.equal(config.publicContract.requiredTests.length, 30);
  assert.equal(createHash('sha256').update(await read(config.publicContract.probeFile)).digest('hex'), config.publicContract.sha256);
  const {sha256, ...payload} = config.entropyContract;
  assert.equal(createHash('sha256').update(JSON.stringify(payload)).digest('hex'), sha256);
  assert.equal(config.entropyContract.groups.length, 23);
  assert.equal(config.entropyContract.groups.reduce((sum, group) => sum + group.sites.reduce((n, site) => n + site.count, 0), 0), 93);
  validateCandidateManifest(JSON.parse(await read('benchmarks/fusion/candidates/gozero-options-v695.json')), config);
  for (const source of config.entropyContract.sources) assert.equal(config.identitySourceFiles[source.path], source.sha256);
});


test('canonical mapping phases use their explicitly pinned test source without weakening originals', async () => {
  const config = JSON.parse(await readFile(new URL('../benchmarks/fusion/go-zero-options-qualification.json', import.meta.url)));
  const original = entropyContractForPhase(config), canonical = entropyContractForPhase(config, true);
  const path = 'core/mapping/unmarshaler_test.go';
  assert.notEqual(original.sources.find(s => s.path === path).sha256, canonical.sources.find(s => s.path === path).sha256);
  assert.equal(canonical.canonicalTestPatchSha256, config.patchSha256.test_patch);
  assert.deepEqual(canonical.groups, original.groups);
  assert.deepEqual(Object.keys(config.canonicalIdentitySourceFiles).sort(), Object.keys(config.identitySourceFiles).sort());
  for (const source of canonical.sources) assert.equal(source.sha256, config.canonicalIdentitySourceFiles[source.path]);
  const {sha256, ...payload} = canonical;
  assert.equal(createHash('sha256').update(JSON.stringify(payload)).digest('hex'), sha256);
  assert.equal(entropyContractForPhase({entropyContract: original}, true), original);
  assert.throws(() => entropyContractForPhase(config, 'yes'), /invalid_canonical_phase/);
});


const legacy = events => 'go version go1.17.5 linux/amd64\n' + events.map(JSON.stringify).join('\n') + '\n';
test('legacy framing preserves real successful and skipped events with raw hashes', () => {
  const events = [{Action: 'run', Package: 'p', Test: 'TestA'},
    {Action: 'pass', Package: 'p', Test: 'TestA'}, {Action: 'pass', Package: 'p'},
    {Action: 'output', Package: 'empty', Output: '? no test files\n'}, {Action: 'skip', Package: 'empty'}];
  const raw = {stdout: legacy(events), exitCode: 0}, framed = prepareGoTestRun(raw, '1.17.5');
  const parsed = parseGoTestRun(framed.stdout, framed.exitCode);
  assert.equal(parsed.passedRun, true); assert.equal(parsed.passed.length, 1);
  assert.equal(framed.jsonFraming.insertedStarts, 2);
  assert.equal(framed.jsonFraming.rawSha256, createHash('sha256').update(raw.stdout).digest('hex'));
  assert.equal(prepareGoTestRun(raw, '1.21.13'), raw);
  assert.throws(() => parseGoTestRun(raw.stdout, raw.exitCode), /go_event_outside_package/);
  for (const event of events) assert.ok(framed.stdout.includes(JSON.stringify(event)));
});

test('legacy framing retains failure, truncation and duplicate-terminal rejection', () => {
  const events = [{Action: 'run', Package: 'p', Test: 'TestA'},
    {Action: 'fail', Package: 'p', Test: 'TestA'}, {Action: 'fail', Package: 'p'}];
  const run = prepareGoTestRun({stdout: legacy(events), exitCode: 1}, '1.17.5');
  const parsed = parseGoTestRun(run.stdout, 1); assert(parsed.complete && !parsed.passedRun);
  const incomplete = prepareGoTestRun({stdout: legacy(events.slice(0, 1)), exitCode: 1}, '1.17.5');
  assert.equal(parseGoTestRun(incomplete.stdout, 1).complete, false);
  for (const extra of [{Action: 'pass', Package: 'p'}, {Action: 'output', Package: 'p', Output: 'late'}]) {
    const duplicate = prepareGoTestRun({stdout: legacy([...events, extra]), exitCode: 1}, '1.17.5');
    assert.throws(() => parseGoTestRun(duplicate.stdout, 1), /go_event_outside_package/);
  }
  assert.throws(() => prepareGoTestRun({stdout: 'go version go1.21.13 linux/amd64\n', exitCode: 0}, '1.17.5'), /legacy_go_version_mismatch/);
});
