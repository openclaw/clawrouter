import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createApi, observeAnalytics } from '../scripts/deploy-train-api.mjs';
import { analyticsDecision, deploymentMessage, deploymentState, greenPushRun, recoveryDecision, splitVersions, verifyDispatch } from '../scripts/deploy-train-policy.mjs';
import { assertAdministratorInput, candidateCommits, waitForSourceCI, deployedSource } from '../scripts/deploy-train-select.mjs';
import { privateCliFailure } from '../scripts/private-cli.mjs';
import { inspectSource } from '../scripts/deploy-train-source.mjs';
import { command, runTrain, uploadVersion } from '../scripts/deploy-train.mjs';
import { assertSecretLineage, uploadMessage } from '../scripts/deploy-train-secrets.mjs';
import { recoverRemote, failureIssue } from '../scripts/deploy-train-recover.mjs';
import { createHash } from 'node:crypto';
import { verifyConsoleAssets } from '../scripts/deploy-console-assets.mjs';
import { native, nativeVersion } from './helpers/deploy-native-fixture.mjs';

const blue = '11111111-1111-1111-1111-111111111111';
const green = '22222222-2222-2222-2222-222222222222';
const sha = 'a'.repeat(40), oldSha = 'b'.repeat(40);
function fixture({ unsafe = false, migration = false, failSmokeAt, failSmokePercentage, lostPost = false, analyticsRows = [], listLag = 0, foreignUpload = false, versionLag = 0, deploymentLag = 0, deploymentReads = [], scriptSettings } = {}) {
  let deployment = { id: 'd0', versions: [{ version_id: blue, percentage: 100 }], annotations: {} };
  let versions = [nativeVersion(blue, oldSha)];
  let time = 1_000_000, smokes = 0, uploads = 0;
  const calls = [], receipts = [], smokeObservations = [];
  const state = { blue, sha, deployedSha: oldSha, run: '123', deploymentId: 'd0', unsafe, migration, native };
  let stale = 0, previous, reads = [];
  const api = createApi({ env: { CLOUDFLARE_API_TOKEN: 'fixture-token', CLOUDFLARE_ACCOUNT_ID: 'fixture-account' }, wait: async (ms) => { time += ms; }, fetchImpl: async (url, init) => {
    calls.push({ url, method: init.method, body: init.body && JSON.parse(init.body), time });
    const path = new URL(url).pathname;
    let result;
    if (path.endsWith('/deployments')) {
      if (init.method === 'POST') {
        const body = JSON.parse(init.body);
        previous = deployment; stale = deploymentLag; reads = [...deploymentReads];
        deployment = { id: `d${calls.length}`, versions: body.versions, annotations: body.annotations };
        result = deployment;
        if (lostPost) { lostPost = false; throw new Error('Lost response after mutation'); }
      } else {
        const next = reads.shift();
        result = { deployments: [next === 'previous' ? previous : next === 'foreign' ? { id: 'foreign' } : stale-- > 0 && previous ? previous : deployment] };
      } // deploymentLag: list trails the POST
    } else if (path.endsWith('/versions')) {
      // listLag: the uploaded candidate stays hidden for that many history reads.
      result = { items: uploads && listLag-- > 0 ? versions.filter((version) => version.id !== green) : versions };
    }
    else if (path.endsWith(`/versions/${green}`)) {
      if (versionLag-- > 0) return Response.json({ success: false, errors: [{ message: 'version not found' }] }, { status: 404 });
      result = nativeVersion(green, sha, blue);
      result.annotations['workers/message'] = uploadMessage(state);
    }
    else if (path.endsWith(`/versions/${blue}`)) result = nativeVersion(blue, oldSha);
    else if (path.endsWith('/script-settings')) result = scriptSettings();
    else if (path.endsWith('/graphql')) return Response.json({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: analyticsRows }] } } });
    else throw new Error(`Unexpected API path: ${path}`);
    return Response.json({ success: true, result });
  } });
  const options = {
    state, api, now: () => time, wait: async (ms) => { time += ms; }, save: (value) => receipts.push(structuredClone(value)),
    upload: async () => { uploads++; versions.unshift({ id: green, annotations: { 'workers/tag': sha, 'workers/message': uploadMessage(state) } }); if (foreignUpload) versions.unshift({ id: '33333333-3333-3333-3333-333333333333', annotations: { 'workers/tag': sha, 'workers/message': uploadMessage(state) } }); if (migration) deployment = { id: 'migration', versions: [{ version_id: green, percentage: 100 }] }; return green; },
    smoke: async () => {
      smokes++;
      smokeObservations.push({ percentage: state.percentage, time });
      time += 100;
      if (smokes === failSmokeAt || (failSmokePercentage !== undefined && state.percentage === failSmokePercentage)) throw new Error('Smoke HTTP 503');
    },
    analytics: async (a, s, t) => a.analytics({ start: new Date(s.startedAt).toISOString(), end: new Date(t).toISOString() }),
  };
  return { options, api, state, calls, receipts, smokeObservations, get deployment() { return deployment; }, get smokes() { return smokes; }, get uploads() { return uploads; } };
}
const posts = (f) => f.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/deployments')).map((c) => c.body);

test('reconciliation requires live logs before upload and every traffic step; no settings mutations', async () => {
  const f = fixture({ scriptSettings: () => ({ observability: { enabled: true, logs: { enabled: true, head_sampling_rate: 1, invocation_logs: false } } }) });
  f.state.observabilityReconciliation = 'retained-diagnostics-v1';
  await runTrain(f.options);
  const reads = f.calls.filter(c => c.url.endsWith('/script-settings'));
  assert.equal(reads.length, 5, 'before upload plus 0/10/50/100');
  assert.ok(reads.every(c => c.method === 'GET' && c.body === undefined));
  assert.equal(f.state.status, 'done');
  assert.ok(f.receipts.some(r => r.observabilityVerifiedAt));
  const absent = fixture({ scriptSettings: () => ({ observability: null }) });
  absent.state.observabilityReconciliation = 'retained-diagnostics-v1';
  await assert.rejects(runTrain(absent.options), /Live observability does not match/);
  assert.equal(absent.uploads, 0);
  assert.equal(posts(absent).length, 0);
});

test('logging drift after zero-percent smoke blocks promotion and restores blue', async () => {
  const f = fixture({ scriptSettings: () => ({ observability: { enabled: true, logs: { enabled: true, head_sampling_rate: 1, invocation_logs: f.state.percentage === 0 } } }) });
  f.state.observabilityReconciliation = 'retained-diagnostics-v1';
  await assert.rejects(runTrain(f.options), /Live observability does not match/);
  assert.deepEqual(posts(f).map(p => p.versions), [splitVersions(blue, green, 0), [{ version_id: blue, percentage: 100 }]]);
  assert.equal(f.state.status, 'rolled-back');
  assert.equal(f.uploads, 1);
});

test('train observes a five-minute canary with frequent smoke, keeps DO order, finishes green100', async () => {
  const f = fixture();
  await runTrain(f.options);
  assert.deepEqual(posts(f).map((p) => p.versions.map((v) => [v.version_id, v.percentage])), [0, 10, 50, 100, 100].map((n) => [[green, n], [blue, 100 - n]]));
  const deployments = f.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/deployments'));
  const tenPercentMs = deployments[2].time - deployments[1].time;
  const fiftyPercentMs = deployments[3].time - deployments[2].time;
  assert.ok(tenPercentMs >= 120_000 && tenPercentMs < 121_000, '10% holds for two minutes plus bounded fixture smoke overhead');
  assert.ok(fiftyPercentMs >= 180_000 && fiftyPercentMs < 181_000, '50% holds for three minutes plus bounded fixture smoke overhead');
  for (const percentage of [10, 50]) {
    const observations = f.smokeObservations.filter((s) => s.percentage === percentage);
    assert.ok(observations.length >= 5, 'each hold repeatedly exercises live smoke rather than just sleeping');
    for (let i = 1; i < observations.length; i++) {
      assert.ok(observations[i].time - observations[i - 1].time <= 30_100, 'no more than 30 seconds between completed smoke and the next check');
    }
  }
  assert.equal(f.state.status, 'done');
  assert.equal(deploymentState(f.deployment).status, 'done');
  assert.equal(f.receipts.find((r) => r.percentage === 0).exposed, true, 'exposure journal precedes the first smoke');
});

test('a version history that briefly trails the upload is re-read; a foreign newer upload still fails', async () => {
  const lagging = fixture({ listLag: 2 });
  await runTrain(lagging.options);
  assert.equal(lagging.state.status, 'done', 'the candidate appears on a later read and the train proceeds');
  const hidden = fixture({ listLag: 99 });
  await assert.rejects(runTrain(hidden.options), /did not appear in the version history/);
  assert.equal(posts(hidden).length, 0, 'no traffic is assigned to an unverified candidate');
  const detail = fixture({ versionLag: 2 });
  await runTrain(detail.options);
  assert.equal(detail.state.status, 'done', 'a brief per-version 404 is re-read');
  const missing = fixture({ versionLag: 99 });
  await assert.rejects(runTrain(missing.options), /404/);
  assert.equal(posts(missing).length, 0);
  const foreign = fixture({ foreignUpload: true });
  await assert.rejects(runTrain(foreign.options), /Latest upload changed during candidate creation/);
  assert.equal(posts(foreign).length, 0);
});

test('a deployments list that trails an accepted split is re-read without repeating the mutation', async () => {
  const lagging = fixture({ deploymentLag: 2 });
  await runTrain(lagging.options);
  assert.equal(lagging.state.status, 'done');
  assert.deepEqual(posts(lagging).map((p) => p.versions.map((v) => v.percentage)), [[0, 100], [10, 90], [50, 50], [100, 0], [100, 0]], 'each split is posted exactly once');
  const stuck = fixture({ deploymentLag: 99 });
  await assert.rejects(runTrain(stuck.options), /readback differs/);
});

test('later previous-deployment reads are observed without replaying the accepted write', async () => {
  const f = fixture({ deploymentReads: ['previous', 'current', 'previous', 'current'] });
  const accepted = await f.api.deploy([{ version_id: green, percentage: 100 }], 'owned', 'd0');
  assert.equal((await f.api.latest()).id, accepted.id);
  assert.equal(posts(f).length, 1);
});

test('persistent previous-deployment reads stop after bounded observation with no write replay', async () => {
  const f = fixture({ deploymentReads: ['current', ...Array(20).fill('previous')] });
  await f.api.deploy([{ version_id: green, percentage: 100 }], 'owned', 'd0');
  const before = f.calls.length;
  await assert.rejects(f.api.latest(), /known previous deployment/);
  assert.equal(f.calls.length - before, 6);
  assert.equal(posts(f).length, 1);
});

test('a foreign deployment after a stale read is returned immediately for ownership rejection', async () => {
  const f = fixture({ deploymentReads: ['current', 'previous', 'foreign', 'current'] });
  const accepted = await f.api.deploy([{ version_id: green, percentage: 100 }], 'owned', 'd0');
  const before = f.calls.length;
  await assert.rejects(f.api.deploy([{ version_id: blue, percentage: 100 }], 'next', accepted.id), /changed outside this train/);
  assert.equal(f.calls.length - before, 2, 'do not poll through foreign ownership to a later owned read');
  assert.equal(posts(f).length, 1);
});

test('zero-only success removes candidate and leaves exactly blue100', async () => {
  const f = fixture();
  await runTrain({ ...f.options, mode: 'zero-smoke' });
  assert.equal(f.smokes, 1);
  assert.equal(f.state.status, 'rehearsed');
  assert.equal(f.state.deploymentId, f.deployment.id);
  assert.deepEqual(f.deployment.versions, [{ version_id: blue, percentage: 100 }]);
});

test('zero-smoke waits for asset version convergence before declaring the rehearsal passed', async () => {
  const f = fixture();
  const bytes = Buffer.from('fixture console asset');
  const asset = { path: '/assets/index-Fixture123.js', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  let calls = 0;
  await runTrain({ ...f.options, mode: 'zero-smoke', smoke: async () => {
    await verifyConsoleAssets({ assets: [asset], baseUrl: 'https://router.example', version: green,
      readinessTimeoutMs: 2_000, now: f.options.now, wait: f.options.wait, log() {},
      fetchImpl: async () => {
        assert.equal(f.state.percentage, 0, 'never promote during asset readiness');
        return new Response(bytes, { headers: { 'x-clawrouter-version-id': calls++ === 0 ? blue : green } });
      } });
  } });
  assert.equal(calls, 2);
  assert.equal(f.state.status, 'rehearsed');
  assert.deepEqual(posts(f).map(p => p.versions), [splitVersions(blue, green, 0), [{ version_id: blue, percentage: 100 }]]);
});

test('a selected-version asset failure preserves diagnostic metadata and restores blue at zero traffic', async () => {
  const f = fixture();
  const asset = { path: '/assets/index-Fixture123.js', bytes: 0, sha256: createHash('sha256').update('').digest('hex') };
  await assert.rejects(runTrain({ ...f.options, smoke: () => verifyConsoleAssets({
    assets: [asset], baseUrl: 'https://router.example', version: green, log() {},
    fetchImpl: async () => new Response('fixture private response', { status: 503, headers: { 'x-clawrouter-version-id': green } }),
  }) }), /http_status/);
  assert.equal(f.state.status, 'rolled-back');
  assert.match(f.state.failure, /index-Fixture123.js/);
  assert.match(f.state.failure, /"status":503/);
  assert.doesNotMatch(f.state.failure, /fixture private response/);
  assert.deepEqual(posts(f).map(p => p.versions), [splitVersions(blue, green, 0), [{ version_id: blue, percentage: 100 }]]);
});

for (const [name, percentage] of [['initial override', 0], ['10 percent', 10], ['50 percent', 50], ['final full cutover', 100]]) {
  test(`smoke breach at ${name} restores blue and throws`, async () => {
    const f = fixture({ failSmokePercentage: percentage });
    await assert.rejects(runTrain(f.options), /Smoke HTTP 503/);
    assert.equal(f.state.status, 'rolled-back');
    assert.equal(f.state.deploymentId, f.deployment.id);
    assert.deepEqual(f.deployment.versions, [{ version_id: blue, percentage: 100 }]);
  });
}

test('injected negative zero-smoke failure never assigns user traffic to green', async () => {
  const f = fixture();
  await assert.rejects(runTrain({ ...f.options, mode: 'zero-failure' }), /Deliberate 0% smoke failure/);
  assert.equal(f.smokes, 0);
  assert.deepEqual(posts(f).map((p) => p.versions), [splitVersions(blue, green, 0), [{ version_id: blue, percentage: 100 }]]);
});

test('rollback-unsafe exposure at zero freezes without rolling storage backwards', async () => {
  const f = fixture({ unsafe: true, failSmokeAt: 1 });
  await assert.rejects(runTrain(f.options), /Smoke HTTP 503/);
  assert.equal(f.state.recovery, 'freeze');
  assert.equal(posts(f).length, 1);
  assert.equal(await recoverRemote(f.api, '123'), 'freeze');
  assert.equal(posts(f).length, 1);
});

test('no-impact rehearsals refuse migration or unsafe candidates before upload', async () => {
  for (const flags of [{ unsafe: true }, { migration: true }]) {
    const f = fixture(flags);
    await assert.rejects(runTrain({ ...f.options, mode: 'zero-smoke' }), /No-impact/);
    assert.equal(f.uploads, 0);
  }
});

test('migration uses one immediate deploy, smoke failure freezes and never posts rollback', async () => {
  const f = fixture({ migration: true, failSmokeAt: 1 });
  await assert.rejects(runTrain(f.options), /Smoke HTTP 503/);
  assert.equal(f.state.recovery, 'freeze');
  assert.equal(posts(f).length, 0);
  assert.deepEqual(f.deployment.versions, [{ version_id: green, percentage: 100 }]);
});

test('green runtime errors breach hold and automatically roll back', async () => {
  const f = fixture({ analyticsRows: [
    { dimensions: { scriptVersion: green }, sum: { requests: 100, errors: 10 } },
    { dimensions: { scriptVersion: blue }, sum: { requests: 100, errors: 1 } },
  ] });
  await assert.rejects(runTrain(f.options), /runtime error rate breached/);
  assert.equal(f.state.status, 'rolled-back');
  assert.equal(f.state.analytics.comparison, true);
  assert.deepEqual(f.deployment.versions, [{ version_id: blue, percentage: 100 }]);
});

test('insufficient traffic is explicit; absolute green errors still trip', () => {
  const rows = [{ dimensions: { scriptVersion: green }, sum: { requests: 10, errors: 3 } }];
  assert.equal(analyticsDecision(rows, blue, green).breach, true);
  assert.equal(analyticsDecision(rows, blue, green).comparison, false);
  assert.equal(analyticsDecision([], blue, green).comparison, false);
  assert.throws(() => analyticsDecision([{ dimensions: { scriptVersion: green }, sum: { requests: 1, errors: 2 } }], blue, green), /Invalid analytics/);
});

test('unavailable optional analytics is reported and mandatory smoke still gates', async () => {
  const f = fixture();
  await runTrain({ ...f.options, analytics: async () => ({ disabled: 'Account Analytics Read unavailable' }) });
  assert.equal(f.state.status, 'done');
  assert.match(f.state.analyticsDisabled, /unavailable/);
  assert.ok(f.smokes > 10);
});

test('lost deployment response is reconciled without retrying the mutation', async () => {
  const f = fixture({ lostPost: true });
  await runTrain({ ...f.options, mode: 'zero-smoke' });
  assert.equal(posts(f).length, 2);
  assert.equal(f.state.status, 'rehearsed');
});

test('independent recovery job reconstructs an interrupted rollout from Cloudflare annotations', async () => {
  const f = fixture();
  const s = { ...f.state, green, exposed: true, status: 'rolling' };
  await f.api.deploy(splitVersions(blue, green, 50), deploymentMessage(s), 'd0');
  assert.match(await recoverRemote(f.api, '123'), /^rollback/);
  assert.deepEqual(f.deployment.versions, [{ version_id: blue, percentage: 100 }]);
  assert.equal(await recoverRemote(f.api, '123'), 'rollback: blue restored to 100%');
  assert.equal(posts(f).length, 2, 'terminal recovery is idempotent without another write');
});

test('another train cannot overwrite an owned deployment and stale compare prevents mutation', async () => {
  const f = fixture();
  await f.api.deploy(splitVersions(blue, green, 10), deploymentMessage({ ...f.state, green, exposed: true, status: 'rolling' }), 'd0');
  assert.equal(await recoverRemote(f.api, '456'), 'no owned deployment to recover');
  await assert.rejects(f.api.deploy([{ version_id: blue, percentage: 100 }], 'stale', 'd0'), /changed outside/);
  assert.equal(posts(f).length, 1);
});

test('dispatch rejects short SHAs, non-main branches and stale expected SHA', () => {
  assert.doesNotThrow(() => verifyDispatch({ event: 'workflow_dispatch', expected: sha.toUpperCase(), sha, ref: 'refs/heads/main' }));
  assert.doesNotThrow(() => verifyDispatch({ event: 'schedule', sha, ref: 'refs/heads/main' }));
  for (const overrides of [{ expected: 'a'.repeat(7) }, { expected: oldSha }, { ref: 'refs/heads/feat/test' }, { event: 'push' }]) {
    assert.throws(() => verifyDispatch({ event: 'workflow_dispatch', expected: sha, sha, ref: 'refs/heads/main', ...overrides }));
  }
});

const run = (head, id, conclusion = 'success') => ({ id, head_sha: head, head_branch: 'main', event: 'push', run_attempt: 1, status: 'completed', conclusion });
const jobs = ['native-codex (0.153.0)', 'native-codex (0.155.0)', 'native-codex (0.156.1)', 'self-host', 'admin', 'admin-fusion-macos', 'worker-precheck', 'worker-package', 'script-tests', ...[1,2,3,4].map(i=>`worker-tests (${i}/4)`)].map((name) => ({ name, status: 'completed', conclusion: 'success' }));
test('selection waits for only the frozen main SHA and never falls back to older green CI',async()=>{
  let reads=0,clock=0;
  const api={github:async path=>{
    if(path.includes('/jobs'))return {jobs,total_count:jobs.length};
    assert(path.includes('head_sha='+sha));
    return {workflow_runs:[{...run(sha,3),status:++reads<3?'in_progress':'completed'},run(oldSha,2)]};
  }};
  assert.equal(await waitForSourceCI({api,sha,now:()=>clock,wait:async ms=>{clock+=ms;}}),3);
  assert.equal(reads,3);assert.equal(greenPushRun([run(sha,1),run(sha,2,'failure')],sha),null);
  for(const conclusion of ['failure','cancelled','skipped'])await assert.rejects(waitForSourceCI({api:{github:async()=>({workflow_runs:[run(sha,3,conclusion),run(oldSha,2)]})},sha}),/failed exact-source/);
  const skipped={github:async path=>path.includes('/jobs')?{total_count:jobs.length,jobs:jobs.map(j=>({...j,conclusion:j.name==='worker-package'?'skipped':'success'}))}:{workflow_runs:[run(sha,1)]}};
  await assert.rejects(waitForSourceCI({api:skipped,sha}),/failed exact-source/);
  await assert.rejects(waitForSourceCI({api:{github:async()=>({workflow_runs:[]})},sha,now:()=>clock,wait:async ms=>{clock+=ms;},timeoutMs:2}),/within 15 minutes/);
});

test('deployment needs every distinct Worker shard in the exact main CI attempt',async()=>{
  for (const shard of jobs.filter(job=>job.name==='worker-precheck'||job.name.startsWith('worker-tests ('))) {
    for (const replacement of [jobs[0],{...shard,conclusion:'skipped'},{...shard,conclusion:'failure'}]) {
      const listing=jobs.map(job=>job===shard?replacement:job);
      const api={github:async path=>path.includes('/jobs')?{total_count:listing.length,jobs:listing}:{workflow_runs:[run(sha,3)]}};
      await assert.rejects(waitForSourceCI({api,sha}),/failed exact-source/);
    }
  }
});

test('legacy source requires exact Cloudflare version plus successful attested historical run', async () => {
  const deployment = { versions: [{ version_id: 'd06cab69-8847-46da-b6b6-cc1585b42371', percentage: 100 }] };
  const api = { version: async () => ({}), github: async () => ({ conclusion: 'success', head_sha: '478974c17edab8da283f4637ae706a4d63885a2e', event: 'workflow_dispatch', path: '.github/workflows/deploy-cloudflare.yml' }) };
  assert.equal((await deployedSource(api, deployment)).deployedSha, '478974c17edab8da283f4637ae706a4d63885a2e');
  await assert.rejects(deployedSource({ ...api, github: async () => ({ conclusion: 'failure' }) }, deployment), /attestation failed/);
  await assert.rejects(deployedSource(api, { versions: [{ version_id: blue, percentage: 100 }] }), /no verified/);
});

test('real git range detects TOML lifecycle changes and rollback-unsafe commit trailer', (t) => {
  mkdirSync('.artifacts', { recursive: true });
  const directory = mkdtempSync(join(process.cwd(), '.artifacts/train-source-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: directory, encoding: 'utf8' }).trim();
  const commit = (text, message) => { writeFileSync(join(directory, 'wrangler.toml'), text); git('add', '.'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
  git('init', '-q');
  const a = commit('name="fixture"\n[[migrations]]\ntag="v1"\nnew_sqlite_classes=["Ledger"]\n', 'first');
  const b = commit('# formatting and reordered fields only\nname = "fixture"\n[[migrations]]\nnew_sqlite_classes = ["Ledger"]\ntag = "v1"\n', 'format');
  assert.deepEqual(inspectSource({ blueSha: a, greenSha: b, cwd: directory }), { migration: false, unsafe: false, nativeControlChanged:true });
  const c = commit('name="fixture"\n[[migrations]]\ntag="v2"\nnew_sqlite_classes=["SecondLedger"]\n', 'new class\n\nClawRouter-Rollback-Unsafe: forward-only fixture format');
  assert.deepEqual(inspectSource({ blueSha: a, greenSha: c, cwd: directory }), { migration: true, unsafe: true, nativeControlChanged:true });
  assert.throws(() => inspectSource({ blueSha: a, greenSha: b, cwd: directory }), /checkout differs/);
  assert.deepEqual(candidateCommits(c, a, git), [], 'queued old event cannot downgrade a newer deployment');
  assert.deepEqual(candidateCommits(a, c, git), [c, b]);
  const d = commit('name="fixture"\n[[migrations]]\ntag="v2"\nnew_sqlite_classes=["SecondLedger"]\n[observability]\nenabled=false\n', 'non-versioned change');
  assert.throws(() => inspectSource({ blueSha: c, greenSha: d, cwd: directory }), /Non-versioned Worker settings/);
});

test('administrator input adoption preserves exact old text and later add-only transitions', async () => {
  const name='CLAWROUTER_ACCESS_ADMIN_EMAILS',text='owner@example.invalid, CoOwner@example.invalid\r\n';
  const version={resources:{bindings:[{name,type:'plain_text',text}]}},api={version:async()=>version},source={blue,deployedSha:sha};
  for (const workflow of ['vars.'+name,'secrets.'+name]) {
    await assertAdministratorInput(api,source,{[name]:text},()=>workflow);
    for (const value of [undefined,text.trim(),text.toLowerCase()]) await assert.rejects(assertAdministratorInput(api,source,{[name]:value},()=>workflow),error=>{assert.match(error.message,/Administrator secret setup/);assert.doesNotMatch(error.message,/@/);return true;});
  }
  await assert.rejects(assertAdministratorInput(api,source,{[name]:text+',new@example.invalid'},()=>'vars.'+name));
  await assertAdministratorInput(api,source,{[name]:text+',new@example.invalid'},()=>'secrets.'+name);
});
test('private CLI failures distinguish safe remedies without returning child output', () => {
  for (const [result,category] of [[{error:{code:'ENOENT'}},'start-failed'],[{reason:'timeout'},'timeout'],[{reason:'cancelled'},'cancelled'],[{reason:'output-limit'},'output-limit'],[{stderr:'HTTP 403 fixture@example.invalid'},'authentication-or-permission'],[{stderr:'HTTP 429 fixture@example.invalid'},'rate-limit'],[{stderr:'ECONNRESET fixture@example.invalid'},'network'],[{stderr:'fixture@example.invalid'},'command-failed']]) {
    const error=privateCliFailure(result,'Fixture');assert(error.message.includes(category));assert.doesNotMatch(error.message,/@|HTTP|ECONNRESET|ENOENT/);
  }
});

test('native source rejects lifecycle, container, actor and fingerprint-owner changes', t => {
  mkdirSync('.artifacts', { recursive: true });
  const directory = mkdtempSync(join(process.cwd(), '.artifacts/train-native-source-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: directory, encoding: 'utf8' }).trim();
  git('init', '-q'); mkdirSync(join(directory, 'worker/large-http'), { recursive: true });
  const config = 'name="fixture"\nmain="worker.mjs"\nkeep_vars=true\nno_bundle=true\n[[migrations]]\ntag="v6-large-http"\nnew_sqlite_classes=["LargeHttpPool","LargeHttpSlot"]\n[[containers]]\nclass_name="LargeHttpSlot"\nscheduling_policy="durable_object"\n[[durable_objects.bindings]]\nname="LARGE_HTTP_POOL"\nclass_name="LargeHttpPool"\n';
  writeFileSync(join(directory, 'wrangler.toml'), config);
  writeFileSync(join(directory, 'worker/large-http/config.ts'), '// fingerprint protocol\n');
  const commit = () => { git('add', '.'); git('commit', '-qm', 'fixture'); return git('rev-parse', 'HEAD'); };
  const base = commit();
  for (const changed of [config.replace('durable_object', 'other'), config.replace('name="LARGE_HTTP_POOL"', 'name="OTHER"'), config.replace('v6-large-http', 'v7')]) {
    writeFileSync(join(directory, 'wrangler.toml'), changed);
    const head = commit();
    for (const nativeCutover of [false,true]) assert.throws(() => inspectSource({ blueSha: base, greenSha: head, cwd: directory, nativeCutover }), /non-versioned|lifecycle or actor/);
  }
  writeFileSync(join(directory, 'wrangler.toml'), config);
  writeFileSync(join(directory, 'worker/large-http/config.ts'), '// changed fingerprint protocol\n');
  const incompatible = commit();
  assert.equal(inspectSource({blueSha:base,greenSha:incompatible,cwd:directory}).nativeControlChanged,true,'owner protocol edits require automatic isolated proof instead of manual release modes');
  for(const name of ['continuous','lifecycle','service'])writeFileSync(join(directory,'worker/large-http/'+name+'.ts'),'// compatible control transition\n');
  const repaired=commit();
  assert.equal(inspectSource({blueSha:base,greenSha:repaired,cwd:directory}).nativeControlChanged,true);

});

test('failure notification reopens and updates one issue without mentions or extra comments', async () => {
  const calls = [];
  const api = { github: async (path, options) => { calls.push({ path, options }); return options ? { number: 9 } : [{ number: 9, title: 'Production deployment train failures', state: 'closed', body: '<!-- clawrouter-production-train-failures -->' }]; } };
  await failureIssue(api, { run: '123', sha, result: 'freeze' });
  assert.equal(calls[1].path, '/issues/9');
  assert.equal(calls[1].options.method, 'PATCH');
  assert.equal(calls[1].options.body.state, 'open');
  assert.doesNotMatch(JSON.stringify(calls[1].options.body), /@|assignee/);
  assert.equal(calls.filter((c) => c.options).length, 1);
});

test('secret changes are refused before any upload process', async () => {
  await assert.rejects(uploadVersion({ blue, run: '123', sha, migration: false }, { CONFIGURE_PROVIDER_SECRETS: 'true' }), /excluded/);
});

test('rehearsed/abandoned code uploads preserve blue lineage, unrelated secret uploads cannot leak forward', () => {
  const candidate = (id, run) => ({ id, annotations: { 'workers/tag': sha, 'workers/message': uploadMessage({ blue, sha, run }) } });
  const previous = candidate(green, '123');
  const next = candidate('33333333-3333-3333-3333-333333333333', '124');
  assert.equal(assertSecretLineage([{ id: blue }], blue), blue);
  assert.equal(assertSecretLineage([next, previous, { id: blue }], blue), next.id);
  const external = { id: '44444444-4444-4444-4444-444444444444', annotations: { 'workers/message': 'secret bulk' } };
  assert.throws(() => assertSecretLineage([external, previous, { id: blue }], blue), /Unproven/);
  assert.throws(() => assertSecretLineage([next, external, previous, { id: blue }], blue), /Unproven/, 'interleaved foreign upload cannot be hidden by a later train annotation');
  assert.throws(() => assertSecretLineage([next, previous], blue), /outside available/);
});

test('Cloudflare analytics permission denial explicitly selects smoke-only mode', async () => {
  const api = createApi({ env: { CLOUDFLARE_API_TOKEN: 'fixture' }, fetchImpl: async () => new Response('', { status: 403 }) });
  const result = await observeAnalytics(api, { startedAt: 1_000 }, 100_000);
  assert.match(result.disabled, /Account Analytics Read/);
});

test('unsupported per-version GraphQL schema is not reported as a successful comparison', async () => {
  const api = createApi({ env: { CLOUDFLARE_API_TOKEN: 'fixture' }, fetchImpl: async () => Response.json({ errors: [{ message: 'Cannot query field scriptVersion' }] }) });
  const result = await api.analytics({ start: '2026-10-22T10:00:00Z', end: '2026-10-22T10:01:00Z' });
  assert.match(result.disabled, /per-version/);
  assert.equal(result.rows, undefined);
});

test('command timeout terminates a descendant CLI before recovery can proceed', async (t) => {
  mkdirSync('.artifacts', { recursive: true });
  const directory = mkdtempSync(join(process.cwd(), '.artifacts/train-timeout-'));
  const executable = join(directory, 'pnpm'), receipt = join(directory, 'ready'), term = join(directory, 'term'), group = join(directory, 'group');
  // Only the parent's command timers are virtual. Process startup, signals,
  // inherited pipes and close remain real, with independent bounded I/O waits.
  const realTimeout = globalThis.setTimeout, realClearTimeout = globalThis.clearTimeout;
  const watchers = new Set(), waits = [];
  const bounded = (pending, label) => new Promise((resolve, reject) => {
    const timer = realTimeout(() => reject(new Error(`${label} did not finish`)), 5_000);
    pending.then(value => { realClearTimeout(timer); resolve(value); }, error => { realClearTimeout(timer); reject(error); });
  });
  const waitReceipt = path => {
    const pending = new Promise((resolve, reject) => {
      let settled = false, timer, watcher, poll;
      const finish = (error, value) => {
        if (settled) return;
        settled = true; realClearTimeout(timer); realClearTimeout(poll); watcher?.close(); watchers.delete(cancel);
        if (error) reject(error); else resolve(value);
      };
      const cancel = () => finish(new Error('fixture receipt wait stopped'));
      const check = () => {
        if(settled)return;
        realClearTimeout(poll);
        try { if (existsSync(path)) finish(null, readFileSync(path, 'utf8')); }
        catch (error) { finish(error); }
        // macOS can coalesce the group/ready rename notifications. Real I/O
        // polling stays bounded and independent of the virtual command timers.
        if(!settled)poll=realTimeout(check,20);
      };
      watchers.add(cancel);
      watcher = watch(directory, check);
      watcher.on('error', error => finish(error));
      timer = realTimeout(() => finish(new Error('fixture receipt deadline')), 5_000);
      check();
    });
    void pending.catch(() => {}); waits.push(pending); return pending;
  };
  let observed, state = 'unstarted', pid, terminalObserved = false;
  const terminal = () => {
    try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') return true; throw error; }
    // A reparented Linux zombie is terminal even before init reaps it.
    if (process.platform === 'linux') {
      try { return /^\d+ \(.*\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8')); }
      catch (error) { if (error.code === 'ENOENT' || error.code === 'ESRCH') return true; throw error; }
    }
    return false;
  };
  const assertTerminal = async () => {
    if (terminalObserved) return;
    const deadline = Date.now() + 1_000;
    while (!terminal()) {
      assert.ok(Date.now() < deadline, 'descendant must have exited, not merely received a signal');
      await new Promise(resolve => realTimeout(resolve, 20));
    }
    terminalObserved = true;
  };
  t.after(async () => {
    let joined = !observed;
    try {
      if (observed) {
        if (state === 'pending') {
          // Failure-prefix cleanup cannot count as the passing close proof.
          t.mock.timers.tick(500); t.mock.timers.tick(5_000);
          if (existsSync(group)) {
            const ownedGroup = Number(readFileSync(group, 'utf8'));
            assert.ok(Number.isSafeInteger(ownedGroup) && ownedGroup > 0);
            try { process.kill(-ownedGroup, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
          }
        }
        await bounded(observed, 'original command close'); joined = true;
        if (pid === undefined && existsSync(receipt)) pid = JSON.parse(readFileSync(receipt, 'utf8')).pid;
        if (pid !== undefined) {
          assert.ok(Number.isSafeInteger(pid) && pid > 0);
          await assertTerminal();
        }
      }
    } finally {
      for (const cancel of [...watchers]) cancel();
      await Promise.allSettled(waits);
      if (joined) {
        t.mock.timers.reset();
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });
  const descendant = `const { renameSync, writeFileSync } = require('node:fs');
const publish = (path, value) => { writeFileSync(path + '.tmp', value); renameSync(path + '.tmp', path); };
process.on('SIGTERM', () => publish(process.env.TEST_TERM, String(process.pid)));
setInterval(() => {}, 1000);
publish(process.env.TEST_RECEIPT, JSON.stringify({ pid: process.pid, parent: process.ppid }));`;
  writeFileSync(executable, `#!${process.execPath}
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
writeFileSync(process.env.TEST_GROUP, String(process.pid));
spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], { stdio: 'inherit' });
setInterval(() => {}, 1000);
`);
  chmodSync(executable, 0o700);
  const ready = waitReceipt(receipt); // Watch before launching the original command.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  state = 'pending';
  const original = command(['fixture'], { env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, TEST_RECEIPT: receipt, TEST_TERM: term, TEST_GROUP: group }, timeout: 500 });
  observed = original.then(value => { state = 'fulfilled'; return { value }; }, error => { state = 'rejected'; return { error }; });
  const started = JSON.parse(await ready); pid = started.pid;
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  assert.equal(started.parent, Number(readFileSync(group, 'utf8')));
  assert.equal(state, 'pending'); assert.equal(terminal(), false);
  t.mock.timers.tick(499);
  assert.equal(state, 'pending'); assert.equal(existsSync(term), false);
  const terminated = waitReceipt(term);
  t.mock.timers.tick(1);
  assert.equal(Number(await terminated), pid);
  assert.equal(state, 'pending'); assert.equal(terminal(), false);
  t.mock.timers.tick(4_999);
  assert.equal(state, 'pending'); assert.equal(terminal(), false);
  t.mock.timers.tick(1);
  const result = await bounded(observed, 'forced original command close');
  assert.equal(state, 'rejected'); assert.match(result.error.message, /timed out/);
  await assertTerminal(); // Recovery is permitted only after this original close proof.
  t.diagnostic('descendant READY and TERM witnessed; original command closed; descendant terminal before recovery');
});
