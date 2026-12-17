import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const profiles = Object.freeze({
  trace: 'go-zero-hosted-qualification.json',
  mapping: 'go-zero-options-qualification.json',
});

export function resolveGoProfile(profile = 'trace') {
  assert.ok(typeof profile === 'string' && Object.hasOwn(profiles, profile), 'invalid_go_profile');
  return {id: profile, configFile: profiles[profile]};
}

export function entropyContractForPhase(config, canonical = false) {
  assert.equal(typeof canonical, 'boolean', 'invalid_canonical_phase');
  return canonical ? config.canonicalEntropyContract ?? config.entropyContract : config.entropyContract;
}

export async function readGoEntropyContext(stage, config, directory, canonical = false) {
  assert.match(directory, /^(?:1|2)-(?:base|empty|reference|original|contract-(?:negative|reference|noop|broad)|candidate-(?:cheap|control)-(?:original|public|canonical))$/);
  const contract = entropyContractForPhase(config, canonical);
  const files = Object.fromEntries(await Promise.all(contract.sources.map(async source =>
    [source.path, await readFile(join(stage, 'private', directory, 'source', source.path), 'utf8')])));
  return {contract, files};
}
