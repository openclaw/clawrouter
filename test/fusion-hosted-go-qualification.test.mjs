import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {assessHostedGoRounds, summarizeGoPhase, phases} from '../scripts/fusion-hosted-go-qualification.mjs';

const round = (number, qualified = true) => ({round: number,
  sourceBoundAssessment: {qualified}, rawAssessment: {strictQualified: false}});

test('qualification requires both complete sequential rounds', () => {
  for (const rounds of [[], [round(1)], [round(1), round(2, false)], [round(2), round(1)], [round(1), round(1)]]) {
    assert.equal(assessHostedGoRounds(rounds).qualified, false);
  }
  assert.deepEqual(assessHostedGoRounds([round(1), round(2)]), {qualified: true, rawStrictQualified: false});
});

test('a failed positive phase cannot admit later rounds', () => {
  const stdout = [{Action: 'start', Package: 'example'}, {Action: 'run', Package: 'example', Test: 'TestA'},
    {Action: 'fail', Package: 'example', Test: 'TestA'}, {Action: 'fail', Package: 'example'}].map(JSON.stringify).join('\n');
  assert.equal(summarizeGoPhase({stdout, exitCode: 1}, 'base').expectedExit, false);
  assert.equal(summarizeGoPhase({stdout, exitCode: 1}, 'empty').expectedExit, true);
  assert.equal(summarizeGoPhase({stdout, exitCode: 0}, 'base').expectedExit, false);
  assert.equal(summarizeGoPhase({stdout: '', exitCode: 1}, 'empty').expectedExit, false);
  assert.deepEqual(phases, ['base', 'empty', 'reference', 'original']);
});

test('hosted profile retains source identities and exact regression enumeration', async () => {
  const config = JSON.parse(await readFile(new URL('../benchmarks/fusion/go-zero-hosted-qualification.json', import.meta.url)));
  assert.equal(config.requiredRegressions.length, 63);
  assert.equal(new Set(config.requiredRegressions.map(x => JSON.stringify(x))).size, 63);
  assert.equal(config.entropyContract.groups.length, 23);
  assert.equal(config.entropyContract.groups.reduce((sum, group) => sum + group.sites.reduce((n, site) => n + site.count, 0), 0), 93);
  const {sha256, ...payload} = config.entropyContract;
  assert.equal(createHash('sha256').update(JSON.stringify(payload)).digest('hex'), sha256);
  for (const source of config.entropyContract.sources) assert.equal(config.identitySourceFiles[source.path], source.sha256);
  assert.equal(config.requiredRegressions.filter(x => x.test.startsWith('TestContentSecurityHandler/http://')).length, 12);
});
