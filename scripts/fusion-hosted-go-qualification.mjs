import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {parseGoTestRun, assessGoQualification} from './fusion-go-qualification.mjs';
import {assessGoPublicContracts} from './fusion-go-public-contracts.mjs';
import {prepareGoTestRun, readGoEntropyContext, resolveGoProfile} from './fusion-go-profiles.mjs';
import {normalizeGoEntropyGroups} from './fusion-go-entropy-groups.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hash = value => createHash('sha256').update(value).digest('hex');
const execute = promisify(execFile);
export const phases = Object.freeze(['base', 'empty', 'reference', 'original']);

export const contractPhases = Object.freeze(['contract-negative', 'contract-reference', 'contract-noop', 'contract-broad']);

export function summarizeGoPhase(run, phase) {
  assert.ok([...phases, ...contractPhases].includes(phase), 'invalid_phase');
  const parsed = parseGoTestRun(run.stdout, run.exitCode);
  return {phase, complete: parsed.complete, exitCode: run.exitCode,
    passed: parsed.passed.length, failed: parsed.failed, skipped: parsed.skipped.length,
    buildFailures: parsed.buildFailures, interrupted: parsed.interrupted,
    expectedExit: ['empty', 'contract-negative', 'contract-noop', 'contract-broad'].includes(phase) ? parsed.complete && run.exitCode === 1 : parsed.passedRun};
}

export function assessHostedGoRounds(rounds) {
  return {qualified: rounds.length === 2 && rounds.every((entry, index) =>
    entry.round === index + 1 && entry.sourceBoundAssessment.qualified === true),
  rawStrictQualified: rounds.length === 2 && rounds.every(entry => entry.rawAssessment.strictQualified === true)};
}

export async function runHostedGoQualification(directory, {profile: profileName = 'trace'} = {}) {
  const selectedProfile = resolveGoProfile(profileName);
  const nativeEnv = {...process.env, FUSION_GO_PROFILE: selectedProfile.id};
  const stage = resolve(directory), report = join(stage, 'report');
  const configBytes = await readFile(join(root, 'benchmarks/fusion', selectedProfile.configFile));
  const config = JSON.parse(configBytes);
  assert.equal(config.rounds, 2);
  await execute('python3', [join(root, 'scripts/fusion-hosted-go-native.py'), 'prepare', stage],
    {maxBuffer: 1048576, env: nativeEnv});
  await mkdir(report);
  const profile = await readFile(join(stage, 'profile.json'));
  const profileData = JSON.parse(profile);
  assert.equal(profileData.configSha256, hash(configBytes));
  assert.equal(profileData.goVersion, config.goVersion ?? '1.21.13');
  assert.equal(profileData.jsonFramingSha256, hash(await readFile(join(root, 'scripts/fusion-go-profiles.mjs'))));
  await writeFile(join(report, 'profile.json'), profile, {flag: 'wx'});
  const result = {schema: 'fusion.hosted-go-qualification.v1', modelCalls: 0,
    configSha256: hash(configBytes), profileSha256: hash(profile),
    driverSha256: hash(await readFile(fileURLToPath(import.meta.url))),
    parserSha256: hash(await readFile(join(root, 'scripts/fusion-go-qualification.mjs'))),
    normalizerSha256: hash(await readFile(join(root, 'scripts/fusion-go-entropy-groups.mjs'))),
    publicCheckerSha256: hash(await readFile(join(root, 'scripts/fusion-go-public-contracts.mjs'))),
    runs: [], rounds: [], qualified: false, sourceBoundQualified: false, rawStrictQualified: false};
  const executePhase = async (round, phase) => {
    assert.equal(hash(await readFile(join(stage, 'profile.json'))), result.profileSha256, 'profile_changed');
    // Python owns the container deadline and cleanup; never kill its parent externally.
    await execute('python3', [join(root, 'scripts/fusion-hosted-go-native.py'), 'phase', stage, String(round), phase],
      {maxBuffer: 1048576, env: nativeEnv});
    const path = join(stage, 'private', `${round}-${phase}`);
    const receiptBytes = await readFile(join(path, 'receipt.json')), receipt = JSON.parse(receiptBytes);
    const stdout = await readFile(join(path, 'stdout'));
    assert.equal(receipt.profileSha256, result.profileSha256);
    assert.equal(receipt.stdoutSha256, hash(stdout));
    assert.equal(receipt.stderrSha256, hash(await readFile(join(path, 'stderr'))));
    assert.equal(receipt.round, round); assert.equal(receipt.phase, phase);
    assert.equal(receipt.cleanupVerified, true); assert.equal(receipt.sourceUnchanged, true);
    const run = prepareGoTestRun({stdout: stdout.toString('utf8'), exitCode: receipt.exitCode}, profileData.goVersion);
    const summary = summarizeGoPhase(run, phase);
    result.runs.push({round, ...summary, receiptSha256: hash(receiptBytes), elapsedMs: receipt.elapsedMs, ...(run.jsonFraming ? {jsonFraming: run.jsonFraming} : {})});
    await writeFile(join(report, `${round}-${phase}.json`), receiptBytes, {flag: 'wx'});
    assert.equal(summary.expectedExit, true, 'unexpected_phase_exit');
    console.log(JSON.stringify({round, phase, passed: summary.passed, failed: summary.failed.length}));
    return run;
  };
  let publicPair;
  try {
    for (const round of [1, 2]) {
      const raw = {}, normalized = {};
      for (const phase of phases) {
        raw[phase] = await executePhase(round, phase);
        const context = await readGoEntropyContext(stage, config, `${round}-${phase}`, ['empty', 'reference'].includes(phase));
        normalized[phase] = normalizeGoEntropyGroups({run: raw[phase], ...context}).run;
      }
      const {runs: rawDetails, ...rawAssessment} = assessGoQualification({...raw, regressionTests: config.requiredRegressions});
      const {runs: normalizedDetails, ...sourceBoundAssessment} = assessGoQualification({...normalized, regressionTests: config.requiredRegressions});
      result.rounds.push({round, rawAssessment, sourceBoundAssessment});
      assert.equal(sourceBoundAssessment.qualified, true, 'round_not_qualified');
      publicPair = {baseline: normalized.base, candidate: normalized.original};
    }
    const qualification = assessHostedGoRounds(result.rounds);
    result.sourceBoundQualified = qualification.qualified;
    result.rawStrictQualified = qualification.rawStrictQualified;
    assert.equal(result.sourceBoundQualified, true, 'source_rounds_not_qualified');
    const negative = await executePhase(1, 'contract-negative');
    const reference = await executePhase(1, 'contract-reference');
    result.publicContract = assessGoPublicContracts({...publicPair, contracts: [{...config.publicContract,
      negative, reference, candidate: reference}]});
    assert.equal(result.publicContract.passed, true, 'public_contract_not_qualified');
    result.publicControls = {};
    for (const phase of ['contract-noop', 'contract-broad']) {
      const rejected = await executePhase(1, phase);
      result.publicControls[phase] = assessGoPublicContracts({...publicPair, contracts: [{...config.publicContract,
        negative: rejected, reference, candidate: reference}]});
      assert.equal(result.publicControls[phase].passed, true, 'public_control_not_rejected');
    }
    result.qualified = result.sourceBoundQualified && result.publicContract.passed
      && Object.values(result.publicControls).every(control => control.passed);
    assert.equal(result.qualified, true, 'public_contract_not_qualified');
  } catch {
    result.failure = 'qualification_stopped';
  } finally {
    await writeFile(join(report, 'summary.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  }
  assert.equal(result.qualified, true, 'hosted_go_not_qualified');
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 3, 'usage: node scripts/fusion-hosted-go-qualification.mjs OUTPUT_DIRECTORY');
  await runHostedGoQualification(process.argv[2], {profile: process.env.FUSION_GO_PROFILE ?? 'trace'});
}
