import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {promisify} from 'node:util';
import {runCheckedText} from '../scripts/fusion-checked-text-cli.mjs';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../scripts/fusion-checked-text-cli.mjs', import.meta.url));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const price = {inputMicrosPerMillion: 1000000, outputMicrosPerMillion: 2000000,
  cachedInputMicrosPerMillion: null, cacheWriteInputMicrosPerMillion: null,
  cacheWrite5mInputMicrosPerMillion: null, cacheWrite1hInputMicrosPerMillion: null,
  effectiveAt: '2026-12-17', source: 'https://provider.example/pricing', maxInputTokens: 10000,
  maxRequestInputTokens: null, defaultMaxOutputTokens: 64, inputTokenOverhead: 0, longContext: null};
const catalog = {version: 'clawrouter.client-catalog.v1', observedAt: '2026-12-17T00:00:00Z',
  scope: {authType: 'proxy_key'}, providers: [{id: 'example', allowed: true, executable: true,
    models: [{id: 'example/alternate', upstream: 'alternate', pricing_ref: 'test', pricing: price}],
    routes: [{endpoint: 'chat', methods: ['POST'], requestFormat: 'openai.chat_completions', responseFormat: 'openai.chat_completions',
      outputTokenLimit: {field: 'max_tokens', minimum: 1, maximum: 256}}],
    offers: [{modelId: 'example/alternate', endpoint: 'chat', route: '/v1/chat/completions', routeKind: 'unified',
      transport: 'http', eligible: true}]}]};

async function fixture(t, {answer = 'A', budget = 100000} = {}) {
  const root = await mkdtemp(join(tmpdir(), 'checked-text-test-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const configPath = join(root, 'job.json'), catalogPath = join(root, 'catalog.json'), outputDirectory = join(root, 'out');
  const job = {version: 1, answerPath: 'answer.txt', verifierModule: './verify.mjs', maxCompletionTokens: 32,
    budgetMicros: budget, fallbackModel: 'example/alternate', messages: [{role: 'user', content: 'provide required letters'}]};
  await Promise.all([
    writeFile(configPath, JSON.stringify(job)), writeFile(catalogPath, JSON.stringify(catalog)),
    writeFile(join(root, 'answer.txt'), answer),
    writeFile(join(root, 'verify.mjs'), 'export function verify(text) { return {a:text.includes("A"), b:text.includes("B")}; }'),
  ]);
  return {configPath, catalogPath, outputDirectory, baseUrl: 'https://router.example', apiKey: 'test-only', job};
}

const completion = (text, finish = 'stop') => ({
  model: 'alternate', service_tier: 'default', choices: [{message: {role: 'assistant', content: text}, finish_reason: finish}],
  usage: {prompt_tokens: 4, completion_tokens: 2, total_tokens: 6},
});

test('passing text completes without a catalog, network or provider credential', async t => {
  const f = await fixture(t, {answer: 'AB\n'});
  const {stdout} = await exec(process.execPath, [cli, '--config', f.configPath, '--out', f.outputDirectory],
    {env: {...process.env, CLAWROUTER_BASE_URL: '', CLAWROUTER_API_KEY: ''}});
  assert.deepEqual(JSON.parse(stdout), {passed: true, selectedAttempt: 0, fallbackCalls: 0, estimatedFallbackCostMicros: 0});
  assert.equal(await readFile(join(f.outputDirectory, 'answer.txt'), 'utf8'), 'AB\n');
  assert.deepEqual((await json(join(f.outputDirectory, 'ledger.json'))).attempts, []);
});

test('CLI sends one original prompt after reserving, accepts an improvement, and refuses output reuse', async t => {
  const f = await fixture(t);
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const ledger = await json(join(f.outputDirectory, 'ledger.json'));
    calls.push({url: req.url, body: JSON.parse(Buffer.concat(chunks)), ledger});
    res.writeHead(200, {'Content-Type': 'application/json', 'x-clawrouter-upstream-provider': 'example'});
    res.end(JSON.stringify(completion('AB')));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const args = [cli, '--config', f.configPath, '--catalog', f.catalogPath, '--out', f.outputDirectory, '--base-url',
    'http://127.0.0.1:' + server.address().port];
  const env = {...process.env, CLAWROUTER_API_KEY: 'test-only'};
  const {stdout} = await exec(process.execPath, args, {env});
  assert.deepEqual(JSON.parse(stdout), {passed: true, selectedAttempt: 1, fallbackCalls: 1, estimatedFallbackCostMicros: 8});
  assert.equal(calls[0].url, '/v1/chat/completions');
  assert.deepEqual(calls[0].body.messages, f.job.messages);
  assert.equal(calls[0].body.max_tokens, 32);
  assert.equal(calls[0].ledger.attempts[0].costMicros, null);
  assert.ok(calls[0].ledger.attempts[0].gateway.requestSha256);
  assert.equal(await readFile(join(f.outputDirectory, 'answer.txt'), 'utf8'), 'AB');
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).spentOrReservedMicros, 8);
  await assert.rejects(exec(process.execPath, args, {env}), e => e.stderr.includes('checked_text_output_exists'));
  assert.equal(calls.length, 1);
});

for (const [label, answer, finish] of [['regresses an existing check', 'B', 'stop'], ['is truncated', 'AB', 'length']]) {
  test('retains the original when the fallback ' + label, async t => {
    const f = await fixture(t);
    const r = await runCheckedText({...f, fetcher: async () => Response.json(completion(answer, finish), {headers: {'x-clawrouter-upstream-provider': 'example'}})});
    assert.deepEqual(r, {passed: false, selectedAttempt: 0, fallbackCalls: 1, estimatedFallbackCostMicros: 8});
    assert.equal(await readFile(join(f.outputDirectory, 'answer.txt'), 'utf8'), 'A');
  });
}

test('budget denial sends no request and an indeterminate charge remains reserved', async t => {
  const limited = await fixture(t, {budget: 0});
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error('upstream failed'); };
  await assert.rejects(runCheckedText({...limited, fetcher}), /gateway_group_reservation_failed/);
  assert.equal(calls, 0);
  const allowed = await fixture(t);
  await assert.rejects(runCheckedText({...allowed, fetcher}), /gateway_group_accounting_failed/);
  assert.equal(calls, 1);
  const ledger = await json(join(allowed.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.ok(ledger.spentOrReservedMicros > 0);
  assert.equal(ledger.attempts[0].costMicros, null);
  await assert.rejects(readFile(join(allowed.outputDirectory, 'result.json')), {code: 'ENOENT'});
});


test('the CLI waits for a verifier deadline and exits through its normal error path', async t => {
  const f = await fixture(t);
  await writeFile(f.configPath, JSON.stringify({...f.job, deadlineMs: 30}));
  await writeFile(join(f.configPath, '..', 'verify.mjs'),
    'export function verify(text, {signal}) { return new Promise(resolve => signal.addEventListener("abort", () => resolve(null), {once:true})); }');
  await assert.rejects(exec(process.execPath, [cli, '--config', f.configPath, '--out', f.outputDirectory]),
    err => err.code === 1 && err.stderr.includes('checked_text_failed') && !err.stderr.includes('unsettled'));
  assert.deepEqual((await json(join(f.outputDirectory, 'ledger.json'))).attempts, []);
});
