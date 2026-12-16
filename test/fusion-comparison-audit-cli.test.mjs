import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, readdir, rm, stat, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import test from 'node:test';
import {auditComparisonFromFiles, comparisonAuditArguments} from '../scripts/fusion-comparison-audit-cli.mjs';
import {comparisonArtifactDigest} from '../scripts/fusion-comparison-audit.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../scripts/fusion-comparison-audit-cli.mjs', import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');
const pin = 'a'.repeat(64), request = 'b'.repeat(64);
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const save = (path, value) => writeFile(path, JSON.stringify(value));
function provider(id, native, factor = 1, long = false) {
  const rates = {inputMicrosPerMillion: 1000000 * factor, outputMicrosPerMillion: 2000000 * factor,
    cachedInputMicrosPerMillion: 100000 * factor, cacheWriteInputMicrosPerMillion: native ? null : 1250000 * factor,
    cacheWrite5mInputMicrosPerMillion: native ? 1250000 * factor : null, cacheWrite1hInputMicrosPerMillion: native ? 2000000 * factor : null};
  const pricing = {...rates, effectiveAt: '2026-12-17', source: 'https://provider.example/pricing',
    maxInputTokens: 1000, maxRequestInputTokens: null, defaultMaxOutputTokens: 200, inputTokenOverhead: 0,
    longContext: long ? {...Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, v === null ? null : v * 3])), thresholdInputTokens: 70} : null,
    ...(native ? {anthropicModifiers: {checkedAt: '2026-12-17', sources: ['https://provider.example/modifiers'],
      fastMultiplier: null, usMultiplier: null, serviceTiers: ['standard']}} : {})};
  const endpoint = native ? 'messages' : 'chat', format = native ? 'anthropic.messages' : 'openai.chat_completions';
  return {id, allowed: true, executable: true, models: ['cheap', 'strong'].map(name => ({id: id + '/' + name,
    upstream: name, pricing_ref: name, pricing: name === 'cheap' ? pricing : {...pricing,
      ...Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, v === null ? null : v * 2])),
      longContext: long ? {...Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, v === null ? null : v * 6])), thresholdInputTokens: 70} : null}})),
  offers: ['cheap', 'strong'].map(name => ({modelId: id + '/' + name, eligible: true, endpoint, transport: 'http',
    route: native ? '/v1/native/anthropic/v1/messages' : '/v1/chat/completions', routeKind: native ? 'native' : 'unified'})),
  routes: [{endpoint, methods: ['POST'], requestFormat: format, responseFormat: format}]};
}
function usage(native) {
  return native ? {input_tokens: 50, output_tokens: 20, cache_read_input_tokens: 10, cache_creation_input_tokens: 20,
    cache_creation: {ephemeral_5m_input_tokens: 12, ephemeral_1h_input_tokens: 8}, service_tier: 'standard', inference_geo: 'global'}
    : {prompt_tokens: 80, completion_tokens: 20, total_tokens: 100, prompt_tokens_details: {cached_tokens: 10, cache_write_tokens: 20},
      completion_tokens_details: {reasoning_tokens: 5}};
}
async function fixture(t, mode = 'chat', long = false) {
  const root = await mkdtemp(join(tmpdir(), 'fusion-comparison-cli-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const catalog = {version: 'clawrouter.client-catalog.v1', observedAt: '2026-12-17T00:00:00Z', scope: {authType: 'proxy_key'},
    providers: [provider('example', false, 1, long), provider('anthropic', true, 1, long)]};
  const catalogPath = join(root, 'catalog.json'), inputPath = join(root, 'input.json'), outputPath = join(root, 'summary.json');
  await save(catalogPath, catalog);
  const input = {version: 1, catalogSha256: hash(await readFile(catalogPath)), pricingFormats: {},
    protocol: {sha256: pin, pairs: 2, expectedTests: 3, priorCostMicros: 10, campaignBudgetMicros: 10000},
    rows: [], calls: [], verifications: [], ledger: {pin, blocked: false, attempts: [], spentOrReservedMicros: 10}};
  for (const pair of [1, 2]) for (const arm of ['candidate', 'control']) {
    const native = mode === 'native' || mode === 'mixed' && arm === 'control';
    const name = arm === 'candidate' ? 'cheap' : 'strong', id = native ? 'anthropic' : 'example', model = id + '/' + name;
    const attemptId = `${pair}-${arm}`, cost = (native ? 122 : 116) * (name === 'cheap' ? 1 : 2) * (long ? 3 : 1);
    const files = [{path: 'main.go', content: 'private source ' + attemptId}];
    input.pricingFormats[model] = native ? 'anthropic.messages' : 'openai.chat_completions';
    input.rows.push({pair, arm, attemptIds: [attemptId], publicPassed: true, files, elapsedMs: arm === 'candidate' ? 5 : 10});
    input.calls.push({pair, arm, attemptId, requestSha256: request, model, reportedModel: name, provider: id,
      serviceTier: native ? undefined : 'default', usage: usage(native), content: 'private completion', httpStatus: 200});
    input.verifications.push({pair, arm, protocolSha256: pin, artifactSha256: comparisonArtifactDigest(files),
      complete: true, valid: true, passed: true, assertions: 3});
    input.ledger.attempts.push({model, reservationMicros: 2000, costMicros: cost, httpStatus: 200,
      gateway: {attemptId, requestSha256: request, attempted: true}});
    input.ledger.spentOrReservedMicros += cost;
  }
  await save(inputPath, input);
  return {root, catalog, input, inputPath, catalogPath, outputPath};
}

for (const mode of ['chat', 'native', 'mixed']) test(`audits ${mode} pricing offline and normalizes all input tokens`, async t => {
  const f = await fixture(t, mode), report = await auditComparisonFromFiles(f);
  assert.equal(report.comparison.smokeGatePassed, true);
  assert.equal(report.comparison.candidate.normalizedMicros, 240);
  assert.equal(report.comparison.control.normalizedMicros, 480);
  assert.equal(report.comparison.newCostMicros, f.input.ledger.spentOrReservedMicros - 10);
  assert.deepEqual(await json(f.outputPath), report);
  assert.equal((await stat(f.outputPath)).mode & 0o777, 0o600);
  assert.doesNotMatch(JSON.stringify(report), /private|provider\.example|example\/|anthropic\//);
});

test('native normalization retains the total context tier', async t => {
  const f = await fixture(t, 'native', true), report = await auditComparisonFromFiles(f);
  assert.equal(report.comparison.candidate.normalizedMicros, 720);
  assert.equal(report.comparison.control.normalizedMicros, 1440);
});

test('CLI publishes a completed failed gate and exits one', async t => {
  const f = await fixture(t); f.input.rows[0].elapsedMs = 20; await save(f.inputPath, f.input);
  await assert.rejects(execute(process.execPath, [cli, '--input', f.inputPath, '--catalog', f.catalogPath, '--out', f.outputPath]), error => {
    assert.equal(error.code, 1); assert.equal(JSON.parse(error.stdout).comparison.smokeGatePassed, false); return true;
  });
  assert.equal((await json(f.outputPath)).comparison.smokeGatePassed, false);
});

for (const [name, mutate] of [
  ['catalog hash', f => f.input.catalogSha256 = '0'.repeat(64)],
  ['missing format', f => delete f.input.pricingFormats['example/cheap']],
  ['extra format', f => f.input.pricingFormats['example/other'] = 'openai.chat_completions'],
  ['wrong format', f => f.input.pricingFormats['example/cheap'] = 'anthropic.messages'],
  ['unknown format', f => f.input.pricingFormats['example/cheap'] = 'unknown'],
  ['unknown usage', f => f.input.calls[0].usage.new_billable_tokens = 1],
  ['unknown provider', f => delete f.input.calls[0].provider],
  ['unbound attempt', f => delete f.input.ledger.attempts[0].gateway.attemptId],
  ['blocked ledger', f => f.input.ledger.blocked = true],
]) test(`rejects ${name} without publishing a summary`, async t => {
  const f = await fixture(t); mutate(f); await save(f.inputPath, f.input);
  await assert.rejects(auditComparisonFromFiles(f));
  await assert.rejects(stat(f.outputPath), {code: 'ENOENT'});
});

test('unsupported native modifiers cannot be removed by normalization', async t => {
  const f = await fixture(t, 'native'); f.input.calls[0].usage.inference_geo = 'us'; await save(f.inputPath, f.input);
  await assert.rejects(auditComparisonFromFiles(f), /invalid_comparison_price/);
  await assert.rejects(stat(f.outputPath), {code: 'ENOENT'});
});

test('preserves existing outputs and input aliases, removing only its own staging file', async t => {
  const f = await fixture(t); await writeFile(f.outputPath, 'keep');
  await assert.rejects(auditComparisonFromFiles(f), /comparison_cli_output_exists/);
  assert.equal(await readFile(f.outputPath, 'utf8'), 'keep');
  const before = await readFile(f.inputPath);
  await assert.rejects(auditComparisonFromFiles({...f, outputPath: f.inputPath}), /comparison_cli_output_exists/);
  assert.deepEqual(await readFile(f.inputPath), before);
  assert.deepEqual((await readdir(f.root)).sort(), ['catalog.json', 'input.json', 'summary.json']);
});

test('symlink inputs and existing output symlinks are not followed', async t => {
  const f = await fixture(t), alias = join(f.root, 'alias.json'); await symlink(f.inputPath, alias);
  await assert.rejects(auditComparisonFromFiles({...f, inputPath: alias}), /comparison_cli_input_unavailable/);
  await symlink(f.inputPath, f.outputPath);
  await assert.rejects(auditComparisonFromFiles(f), /comparison_cli_output_exists/);
  assert.deepEqual(await json(f.inputPath), f.input);
});

test('invalid input and oversized files exit two without content or path leakage', async t => {
  const f = await fixture(t); await writeFile(f.inputPath, 'private-content invalid json');
  await assert.rejects(execute(process.execPath, [cli, '--input', f.inputPath, '--catalog', f.catalogPath, '--out', f.outputPath]), error => {
    assert.equal(error.code, 2); assert.equal(error.stdout, '');
    assert.deepEqual(JSON.parse(error.stderr), {error: 'comparison_cli_invalid_json'}); return true;
  });
  await writeFile(f.inputPath, Buffer.alloc(16 * 1024 * 1024 + 1));
  await assert.rejects(auditComparisonFromFiles(f), /comparison_cli_input_too_large/);
});

test('the CLI accepts no credentials, duplicate options or missing paths', async () => {
  for (const args of [[], ['--input', 'a'], ['--input', 'a', '--input', 'b'],
    ['--key', 'secret'], ['--input', '--catalog', 'b'], ['--input', 'a', '--catalog', 'b', '--out']]) {
    assert.throws(() => comparisonAuditArguments(args), /comparison_cli_invalid_arguments/);
  }
  assert.deepEqual(comparisonAuditArguments(['--out', 'c', '--catalog', 'b', '--input', 'a']),
    {outputPath: 'c', catalogPath: 'b', inputPath: 'a'});
});

test('chat normalization preserves the reported service tier', async t => {
  const f = await fixture(t);
  for (const model of f.catalog.providers[0].models) {
    const rateKeys = ['inputMicrosPerMillion', 'outputMicrosPerMillion', 'cachedInputMicrosPerMillion',
      'cacheWriteInputMicrosPerMillion', 'cacheWrite5mInputMicrosPerMillion', 'cacheWrite1hInputMicrosPerMillion'];
    model.pricing.serviceTiers = [{id: 'priority', aliases: [], maxInputTokens: null, longContext: null,
      ...Object.fromEntries(rateKeys.map(key => [key, model.pricing[key] === null ? null : model.pricing[key] * 3]))}];
  }
  await save(f.catalogPath, f.catalog); f.input.catalogSha256 = hash(await readFile(f.catalogPath));
  for (const call of f.input.calls) call.serviceTier = 'priority';
  for (const attempt of f.input.ledger.attempts) attempt.costMicros *= 3;
  f.input.ledger.spentOrReservedMicros = 10 + f.input.ledger.attempts.reduce((sum, a) => sum + a.costMicros, 0);
  await save(f.inputPath, f.input);
  const report = await auditComparisonFromFiles(f);
  assert.equal(report.comparison.candidate.normalizedMicros, 720);
  assert.equal(report.comparison.control.normalizedMicros, 1440);
});

test('known undispatched failures need no fictitious pricing model or call', async t => {
  const f = await fixture(t); f.input.pricingFormats = {}; f.input.calls = []; f.input.verifications = [];
  for (const row of f.input.rows) {row.publicPassed = false; row.files = null;}
  for (const attempt of f.input.ledger.attempts) {attempt.gateway.attempted = false; attempt.costMicros = 0; attempt.httpStatus = null;}
  f.input.ledger.spentOrReservedMicros = 10; await save(f.inputPath, f.input);
  const report = await auditComparisonFromFiles(f);
  assert.equal(report.comparison.smokeGatePassed, false);
  assert.equal(report.comparison.newCostMicros, 0);
  assert.equal(report.comparison.candidate.calls, 0);
});
