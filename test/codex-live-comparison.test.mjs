import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';
import { compare, rates } from '../scripts/codex-live-comparison.mjs';

const env = {
  GITHUB_REPOSITORY: 'openclaw/clawrouter', GITHUB_REF: 'refs/heads/main', GITHUB_REF_PROTECTED: 'true',
  GITHUB_EVENT_NAME: 'schedule', GITHUB_RUN_ATTEMPT: '1', CODEX_LIVE_ENABLED: '1', CODEX_LIVE_BUDGET_MICROS: '4480',
  CODEX_LIVE_DIRECT_KEY: 'sk-proj-' + 'synthetic', CODEX_LIVE_ROUTER_KEY: 'clawrouter-live-canary-' + 'synthetic',
};

function sample(body) {
  const marker = JSON.parse(body).input.match(/[a-f0-9]{16}/)[0];
  return {
    status: 'completed', service_tier: 'default', model: 'gpt-5.4-2026-03-05',
    output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: marker + ':42' }] }],
    usage: { input_tokens: 40, input_tokens_details: { cached_tokens: 0 }, output_tokens: 10, total_tokens: 50 },
  };
}

async function run(change, times = [0, 100, 100, 300]) {
  const calls = [];
  const report = await compare(env, async (url, init) => {
    calls.push({ url, ...init });
    const data = sample(init.body);
    return change?.(data, calls.length) ?? Response.json(data);
  }, () => times.shift());
  return { report, calls };
}

test('workflow has one opt-in protected job and no PR, caller inputs or inherited key steps', () => {
  const source = readFileSync('.github/workflows/codex-live-comparison.yml', 'utf8');
  const workflow = parse(source);
  assert.deepEqual(workflow.on, { workflow_dispatch: null, schedule: [{ cron: '23 7 * * 2' }] });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(workflow.jobs), ['compare']);
  const job = workflow.jobs.compare;
  assert.equal(job.environment, 'codex-live-comparison');
  assert.equal(job.if, "github.repository == 'openclaw/clawrouter' && github.ref == 'refs/heads/main' && github.ref_protected && " +
    "(github.event_name == 'workflow_dispatch' || github.event_name == 'schedule') && github.run_attempt == '1' && vars.CODEX_LIVE_ENABLED == '1'");
  assert.equal(job.steps.length, 3);
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.equal(job.steps[0].with.ref, '${{ github.sha }}');
  for (const step of job.steps.slice(0, 2)) assert.match(step.uses, /^actions\/(checkout|setup-node)@[a-f0-9]{40}$/);
  const last = job.steps.at(-1);
  assert.equal(last.run, 'node scripts/codex-live-comparison.mjs');
  assert.equal(source.match(/secrets\./g).length, 2);
  for (const key of ['CODEX_LIVE_DIRECT_KEY', 'CODEX_LIVE_ROUTER_KEY']) assert.equal(last.env[key], '${{ secrets.' + key + ' }}');
});

test('budget rates track the standard short-context OpenAI manifest', () => {
  const provider = parse(readFileSync('providers/openai.provider.yaml', 'utf8'));
  const { pricing } = provider.models.entries.find(entry => entry.upstream === 'gpt-5.4');
  const standard = pricing.serviceTiers.find(tier => tier.id === 'default');
  for (const [name, value] of Object.entries(rates)) assert.equal(value, standard[name]);
  assert.ok(standard.longContext.thresholdInputTokens > 512);
});

test('missing gates, untrusted runs, invalid keys and insufficient combined budgets never fetch', async () => {
  let calls = 0;
  for (const overrides of [
    ...Object.keys(env).map(key => ({ [key]: undefined })),
    { GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_EVENT_NAME: 'pull_request_target' }, { GITHUB_RUN_ATTEMPT: '2' },
    { GITHUB_REPOSITORY: 'fork/clawrouter' }, { GITHUB_REF: 'refs/heads/MAIN' }, { GITHUB_REF_PROTECTED: 'false' },
    { CODEX_LIVE_ENABLED: '0' }, { CODEX_LIVE_DIRECT_KEY: env.CODEX_LIVE_ROUTER_KEY }, { CODEX_LIVE_ROUTER_KEY: env.CODEX_LIVE_DIRECT_KEY },
    ...['0', '2240', '4479', '4480.1', '5e3', 'Infinity', ' 4480', '9999999'].map(CODEX_LIVE_BUDGET_MICROS => ({ CODEX_LIVE_BUDGET_MICROS })),
  ]) assert.deepEqual(await compare({ ...env, ...overrides }, () => calls++), { status: 'blocked' });
  assert.equal(calls, 0);
  const cli = spawnSync(process.execPath, ['scripts/codex-live-comparison.mjs'], { env: {}, encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.deepEqual(JSON.parse(cli.stdout), { status: 'blocked' });
  assert.equal(cli.stderr, '');
});

test('exactly two identical bounded requests, isolated keys, cached discount and content-free report', async () => {
  const { report, calls } = await run((data, n) => { if (n === 2) data.usage.input_tokens_details.cached_tokens = 5; });
  assert.deepEqual(calls.map(call => call.url), ['https://api.openai.com/v1/responses', 'https://clawrouter.openclaw.ai/v1/native/openai/v1/responses']);
  assert.deepEqual(calls.map(call => call.headers.authorization), ['Bearer ' + env.CODEX_LIVE_DIRECT_KEY, 'Bearer ' + env.CODEX_LIVE_ROUTER_KEY]);
  assert.equal(calls[0].body, calls[1].body);
  for (const call of calls) {
    assert.equal(call.method, 'POST');
    assert.equal(call.redirect, 'error');
    assert.ok(call.signal instanceof AbortSignal);
  }
  const { input, ...params } = JSON.parse(calls[0].body);
  assert.match(input, /17 and 25/);
  assert.deepEqual(params, { model: 'gpt-5.4', store: false, stream: false, tools: [], service_tier: 'default', reasoning: { effort: 'none' }, max_output_tokens: 64 });
  assert.deepEqual(report, {
    status: 'passed',
    direct: { status: 'passed', latencyMs: 100, usage: { input: 40, cached: 0, output: 10, total: 50, estimatedMicros: 250 } },
    routed: { status: 'passed', latencyMs: 200, usage: { input: 40, cached: 5, output: 10, total: 50, estimatedMicros: 239 } },
  });
  const manual = await compare({ ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }, (_, init) => Response.json(sample(init.body)));
  assert.equal(manual.status, 'passed');
});

test('wrong marker, refusal, tool output, incomplete, latency or cost regression fails', async () => {
  for (const mutate of [
    d => { d.output[0].content[0].text = 'private-output'; }, d => { d.output[0].content[0].type = 'refusal'; },
    d => { d.output.push({ type: 'function_call' }); }, d => { d.status = 'incomplete'; },
    d => { d.usage.output_tokens = 30; d.usage.total_tokens = 70; },
  ]) {
    const { report } = await run((d, n) => { if (n === 2) mutate(d); });
    assert.equal(report.status, 'degraded');
    assert.doesNotMatch(JSON.stringify(report), /private-output/);
  }
  assert.equal((await run(null, [0, 100, 100, 2401])).report.status, 'degraded');
  const mismatch = await run((d, n) => { if (n === 2) d.model = 'gpt-5.4'; });
  assert.equal(mismatch.report.status, 'unknown');
});

test('unknown or out-of-bound accounting is never a zero-cost success; stop after uncertain direct spend', async () => {
  for (const mutate of [
    d => { delete d.usage; }, d => { delete d.usage.input_tokens_details; }, d => { d.usage.input_tokens_details.cached_tokens = 41; },
    d => { d.usage.total_tokens = 0; }, d => { d.usage.input_tokens = 513; d.usage.total_tokens = 523; },
    d => { d.usage.output_tokens = 65; d.usage.total_tokens = 105; }, d => { d.service_tier = 'priority'; }, d => { d.model = 'other'; },
  ]) {
    const { report, calls } = await run(mutate);
    assert.equal(calls.length, 1);
    assert.equal(report.status, 'unknown');
    assert.equal(report.direct.usage, null);
    assert.equal(report.routed.status, 'skipped');
  }
  const missing = await run((d, n) => { if (n === 2) delete d.usage; });
  assert.equal(missing.report.status, 'unknown');
  assert.equal(missing.report.routed.usage, null);
});

test('no retry or diagnostic leakage on HTTP, transport, size, parse or timeout failures', async t => {
  for (const fail of [() => new Response('sensitive', { status: 429 }), () => { throw Error('sensitive'); },
    () => new Response('sensitive'), () => new Response('sensitive'.repeat(10000))]) {
    const { report, calls } = await run((d, n) => n === 2 ? fail() : undefined);
    assert.equal(calls.length, 2);
    assert.equal(report.status, 'unknown');
    assert.doesNotMatch(JSON.stringify(report), /sensitive|https:|synthetic/);
  }
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  const report = await compare(env, (_, init) => init.signal.throwIfAborted());
  assert.equal(AbortSignal.timeout.mock.calls[0].arguments[0], 20000);
  assert.equal(report.direct.status, 'timeout');
});
