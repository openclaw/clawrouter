import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {prepareGoTestRun, readGoEntropyContext, resolveGoProfile} from './fusion-go-profiles.mjs';
import {runHostedGoQualification} from './fusion-hosted-go-qualification.mjs';
import {assessGoQualification, parseGoTestRun} from './fusion-go-qualification.mjs';
import {assessGoPublicContracts} from './fusion-go-public-contracts.mjs';
import {normalizeGoEntropyGroups} from './fusion-go-entropy-groups.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const execute = promisify(execFile);
export const candidateArms = Object.freeze(['cheap', 'control']);

export function validateCandidateManifest(value, config) {
  assert.equal(value?.schema, 'fusion.sealed-go-pair.v1');
  assert.equal(value.instanceId, config.instanceId);
  assert.equal(value.baseCommit, config.baseCommit);
  assert.deepEqual(Object.keys(value.artifacts).sort(), [...candidateArms]);
  assert.equal(hash(JSON.stringify(value.artifacts)), value.selectionSha256, 'selection_hash_mismatch');
  for (const arm of candidateArms) {
    const candidate = value.artifacts[arm];
    assert.equal(candidate.publicPassed, true, 'candidate_public_not_passed');
    assert.equal(candidate.files.length, 1, 'invalid_candidate_files');
    const file = candidate.files[0];
    assert.deepEqual(Object.keys(file).sort(), ['content', 'path']);
    assert.equal(file.path, config.candidateEditPath ?? 'rest/handler/tracinghandler.go', 'invalid_candidate_path');
    assert.equal(typeof file.content, 'string');
    assert.ok(Buffer.byteLength(file.content) <= 65536, 'candidate_too_large');
    assert.equal(hash(JSON.stringify(candidate.files)), candidate.filesSha256, 'candidate_hash_mismatch');
  }
  return value;
}

export function normalizeCandidateRun(run, contract, files) {
  // Entropy mapping proves passing identities; a rejected run needs no success proof.
  // Preserve its complete raw failure rather than stopping evaluation of the other arm.
  const parsed = parseGoTestRun(run.stdout, run.exitCode);
  assert.ok(parsed.complete && [0, 1].includes(run.exitCode), 'candidate_run_incomplete');
  if (!parsed.passedRun) return run;
  return normalizeGoEntropyGroups({run, contract, files}).run;
}

export function assessCandidateRuns({base, empty, original, canonical, negative, reference, candidate, config}) {
  const {runs, ...originalAndCanonical} = assessGoQualification({base, empty, original,
    reference: canonical, regressionTests: config.requiredRegressions});
  const publicContract = assessGoPublicContracts({baseline: base, candidate: original,
    contracts: [{...config.publicContract, negative, reference, candidate}]});
  return {accepted: originalAndCanonical.qualified && publicContract.passed, originalAndCanonical, publicContract};
}

export async function runHostedGoCandidates(directory, manifestPath, {profile = 'trace'} = {}) {
  const selectedProfile = resolveGoProfile(profile);
  const nativeEnv = {...process.env, FUSION_GO_PROFILE: selectedProfile.id};
  // Freeze both actor outputs before opening any canonical tests.
  const stage = resolve(directory), manifestBytes = await readFile(manifestPath);
  assert.ok(manifestBytes.length <= 150000, 'manifest_too_large');
  const config = JSON.parse(await readFile(join(root, 'benchmarks/fusion', selectedProfile.configFile)));
  const manifest = validateCandidateManifest(JSON.parse(manifestBytes), config), manifestSha256 = hash(manifestBytes);
  const qualification = await runHostedGoQualification(stage, {profile: selectedProfile.id});
  const frozenPath = join(stage, 'private/sealed-candidates.json');
  await writeFile(frozenPath, manifestBytes, {flag: 'wx', mode: 0o600});
  const profileBytes = await readFile(join(stage, 'profile.json')), profileSha256 = hash(profileBytes);
  const profileData = JSON.parse(profileBytes);
  assert.equal(profileData.jsonFramingSha256, hash(await readFile(join(root, 'scripts/fusion-go-profiles.mjs'))));
  const readRun = async name => {
    const path = join(stage, 'private', name), receiptBytes = await readFile(join(path, 'receipt.json'));
    const receipt = JSON.parse(receiptBytes), stdout = await readFile(join(path, 'stdout'));
    assert.equal(receipt.profileSha256, profileSha256);
    assert.equal(receipt.stdoutSha256, hash(stdout));
    assert.equal(receipt.stderrSha256, hash(await readFile(join(path, 'stderr'))));
    assert.equal(receipt.cleanupVerified, true); assert.equal(receipt.sourceUnchanged, true);
    const run = prepareGoTestRun({stdout: stdout.toString(), exitCode: receipt.exitCode}, profileData.goVersion);
    const parsed = parseGoTestRun(run.stdout, run.exitCode);
    assert.ok(parsed.complete && [0, 1].includes(run.exitCode), 'hosted_run_incomplete');
    return {run, receipt, receiptBytes};
  };
  const normalize = async (run, directory, canonical) => {
    const context = await readGoEntropyContext(stage, config, directory, canonical);
    return normalizeGoEntropyGroups({run, ...context}).run;
  };
  const controls = {};
  for (const [key, name] of Object.entries({base: '2-base', empty: '2-empty', negative: '1-contract-negative', reference: '1-contract-reference'})) {
    const {run} = await readRun(name);
    controls[key] = key === 'base' || key === 'empty' ? await normalize(run, name, key === 'empty') : run;
  }
  const report = {schema: 'fusion.hosted-go-candidates.v1', manifestSha256,
    profileSha256, goVersion: profileData.goVersion, sourceQualified: qualification.qualified, modelCalls: 0, arms: {}, complete: false};
  try {
    for (const arm of candidateArms) {
      const runs = {};
      for (const kind of ['original', 'public', 'canonical']) {
        assert.equal(hash(await readFile(frozenPath)), manifestSha256, 'manifest_changed');
        const name = 'candidate-' + arm + '-' + kind;
        await execute('python3', [join(root, 'scripts/fusion-hosted-go-native.py'), 'candidate',
          stage, arm, kind, frozenPath, manifestSha256], {maxBuffer: 1048576, env: nativeEnv});
        const {run, receipt, receiptBytes} = await readRun('1-' + name);
        assert.equal(receipt.phase, name); assert.equal(receipt.round, 1);
        const nativeHash = hash(JSON.stringify(manifest.artifacts[arm].files.map(file => ({content: file.content, path: file.path}))));
        assert.equal(receipt.candidateFilesSha256, nativeHash);
        assert.equal(receipt.sourceReadOnly, true); assert.equal(receipt.network, 'none');
        await writeFile(join(stage, 'report', name + '.json'), receiptBytes, {flag: 'wx'});
        if (kind === 'public') runs[kind] = run;
        else {
          const context = await readGoEntropyContext(stage, config, '1-' + name, kind === 'canonical');
          runs[kind] = normalizeCandidateRun(run, context.contract, context.files);
        }
      }
      report.arms[arm] = assessCandidateRuns({...controls, ...runs, candidate: runs.public, config});
      console.log(JSON.stringify({arm, accepted: report.arms[arm].accepted}));
    }
    report.complete = true;
  } finally {
    await writeFile(join(stage, 'report/candidates.json'), JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
  }
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 4, 'usage: node scripts/fusion-hosted-go-candidates.mjs OUTPUT_DIRECTORY MANIFEST');
  assert.match(process.argv[3], /^benchmarks\/fusion\/candidates\/[a-z0-9-]+\.json$/, 'invalid_manifest_path');
  await runHostedGoCandidates(process.argv[2], process.argv[3], {profile: process.env.FUSION_GO_PROFILE ?? 'trace'});
}
