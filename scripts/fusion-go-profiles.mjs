import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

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

/** Go 1.17 omits package-start framing. Preserve every real event and outcome. */
export function prepareGoTestRun(run, goVersion) {
  if (goVersion !== '1.17.5') return run;
  assert.ok(typeof run?.stdout === 'string' && Number.isInteger(run.exitCode), 'invalid_legacy_go_run');
  const lines = run.stdout.split('\n');
  assert.equal(lines[0], 'go version go1.17.5 linux/amd64', 'legacy_go_version_mismatch');
  const packages = new Set(), framed = [];
  for (const [index, line] of lines.entries()) {
    if (index === 0 || !line.trim()) { framed.push(line); continue; }
    if (/^FAIL\t\S+ \[build failed\]$/.test(line)) { framed.push(line); continue; }
    const event = JSON.parse(line);
    assert.ok(event && !Array.isArray(event) && event.Action !== 'start', 'invalid_legacy_go_event');
    if (!String(event.Action).startsWith('build-')) {
      assert.ok(typeof event.Package === 'string' && event.Package.length > 0, 'invalid_legacy_go_package');
      if (!packages.has(event.Package)) {
        packages.add(event.Package);
        framed.push(JSON.stringify({Action: 'start', Package: event.Package}));
      }
    }
    framed.push(line);
  }
  const stdout = framed.join('\n'), hash = value => createHash('sha256').update(value).digest('hex');
  return {...run, stdout, jsonFraming: {format: 'go1.17.5-package-starts', insertedStarts: packages.size,
    rawSha256: hash(run.stdout), framedSha256: hash(stdout)}};
}
