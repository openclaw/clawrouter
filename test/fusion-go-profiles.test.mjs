import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {entropyContractForPhase, resolveGoProfile} from '../scripts/fusion-go-profiles.mjs';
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
