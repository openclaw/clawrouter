import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { runCheckedText } from '../../../../scripts/fusion-checked-text-cli.mjs';

import { routes } from './score.mjs';

const names = ['qwen', 'llama'];
const pricing = {
  inputMicrosPerMillion: 1000000,
  outputMicrosPerMillion: 2000000,
  cachedInputMicrosPerMillion: null,
  cacheWriteInputMicrosPerMillion: null,
  cacheWrite5mInputMicrosPerMillion: null,
  cacheWrite1hInputMicrosPerMillion: null,
  effectiveAt: '2026-12-17',
  source: 'https://provider.example/pricing',
  maxInputTokens: 8192,
  maxRequestInputTokens: null,
  defaultMaxOutputTokens: 512,
  inputTokenOverhead: 0,
  longContext: null,
};
const provider = {
  id: 'offline',
  allowed: true,
  executable: true,
  models: names.map((name) => ({ id: 'offline/' + name, upstream: name, pricing_ref: 'local', pricing })),
  routes: [{
    endpoint: 'chat',
    methods: ['POST'],
    requestFormat: 'openai.chat_completions',
    responseFormat: 'openai.chat_completions',
    outputTokenLimit: { field: 'max_tokens', minimum: 1, maximum: 512 },
  }],
  offers: names.map((name) => ({
    modelId: 'offline/' + name,
    endpoint: 'chat',
    route: '/v1/chat/completions',
    routeKind: 'unified',
    transport: 'http',
    eligible: true,
  })),
};
const catalog = {
  version: 'clawrouter.client-catalog.v1',
  observedAt: '2026-12-17T00:00:00Z',
  scope: { authType: 'proxy_key' },
  providers: [provider],
};
// The CLI's final writer receives the original messages. Repairing with a
// second editor is a separate research arm in the public-only selector.
const mode = process.argv[2] ?? 'repair';
assert.ok(['repair', 'archived-lead'].includes(mode));
const archivedLead = mode === 'archived-lead';
const controls = archivedLead
  ? [['thenQwen', ['qwenBlind']], ['thenLlama', ['llamaBlind']]]
  : Object.entries(routes).filter(([name]) => name !== 'direct' && name !== 'repairThenLlamaRepair');
const hash = (text) => createHash('sha256').update(text).digest('hex');
const model = (arm) => arm.startsWith('qwen') ? 'qwen' : 'llama';

async function qualifyRow(row, root, catalogPath, order) {
  const first = order[0],
    job = {
      version: 1,
      answerPath: 'answer.txt',
      verifierModule: 'verify.mjs',
      messages: row.messages,
      maxCompletionTokens: 512,
      budgetMicros: 1000000,
    };
  if (first.endsWith('Repair')) {
    job.repairModel = 'offline/' + model(first);
    job.repairInstruction = 'Return only the Python code for the requested solution.';
  } else job.fallbackModel = 'offline/' + model(first);
  if (order.length === 2) job.fallbackModel = 'offline/' + model(order[1]);
  const text = (arm) => row.draws[arm].usable ? row.draws[arm].text : '';
  const anchor = text('anchor'), grades = {};
  for (const [arm, d] of Object.entries(row.draws)) {
    if (arm !== 'anchor' && !d.usable) continue;
    const key = hash(text(arm));
    if (Object.hasOwn(grades, key)) assert.equal(grades[key], d.public);
    grades[key] = d.public;
  }
  const outputDirectory = join(root, 'out');
  const configPath = join(root, 'job.json');
  await writeFile(configPath, JSON.stringify(job));
  await writeFile(join(root, 'answer.txt'), anchor);
  await copyFile(new URL('./replay-verifier.mjs', import.meta.url), join(root, 'verify.mjs'));
  await writeFile(join(root, 'public.json'), JSON.stringify({ checks: grades, feedback: row.feedback }));
  const seen = [];
  const result = await runCheckedText({
    configPath,
    outputDirectory,
    catalogPath,
    baseUrl: 'https://offline.example',
    apiKey: 'replay-only',
    fetcher: async (_url, init) => {
      const arm = order[seen.length], d = row.draws[arm], body = JSON.parse(init.body);
      assert.ok(
        d && (d.usable && d.stop === 'stop' || !d.usable && d.stop === 'length'),
        'unsupported captured disposition',
      );
      assert.equal(body.model, 'offline/' + model(arm));
      assert.equal(body.max_tokens, 512);
      assert.deepEqual(body.messages, d.messages);
      const ledger = JSON.parse(await readFile(join(outputDirectory, 'ledger.json'), 'utf8'));
      assert.equal(ledger.attempts.length, seen.length + 1);
      assert.equal(ledger.attempts.at(-1).costMicros, null);
      seen.push(arm);
      return Response.json({
        model: model(arm),
        service_tier: 'default',
        choices: [{ message: { role: 'assistant', content: d.text }, finish_reason: d.stop }],
        usage: {
          prompt_tokens: d.promptTokens,
          completion_tokens: d.outputTokens,
          total_tokens: d.promptTokens + d.outputTokens,
        },
      }, { headers: { 'x-clawrouter-upstream-provider': 'offline' } });
    },
  });
  let selected = 'anchor';
  const expected = [];
  for (const arm of order) {
    if (row.draws[selected].public) break;
    expected.push(arm);
    if (row.draws[arm].public) selected = arm;
  }
  assert.deepEqual(seen, expected);
  assert.equal(result.selectedAttempt, selected === 'anchor' ? 0 : order.indexOf(selected) + 1);
  assert.equal(await readFile(join(outputDirectory, 'answer.txt'), 'utf8'), text(selected));
  const ledger = JSON.parse(await readFile(join(outputDirectory, 'ledger.json'), 'utf8'));
  assert.ok(!ledger.blocked && ledger.attempts.every((a) => Number.isSafeInteger(a.costMicros)));
  return {
    calls: 1 + seen.length,
    full: Number(row.draws[selected].full),
    held: Number(row.draws[selected].held),
  };
}

const root = await mkdtemp(join(tmpdir(), 'fusion-numeric-cli-'));
try {
  const catalogPath = join(root, 'catalog.json');
  await writeFile(catalogPath, JSON.stringify(catalog));
  const results = {}, ids = new Set();
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const row = JSON.parse(line);
    assert.ok(!ids.has(row.id));
    ids.add(row.id);
    const library = results[row.library] ??= {};
    for (const [name, order] of controls) {
      const trial = await mkdtemp(join(root, 'job-'));
      const r = await qualifyRow(row, trial, catalogPath, order);
      await rm(trial, { recursive: true });
      const tally = library[name] ??= { tasks: 0, calls: 0, held: 0, full: 0, gatewayBodies: 0 };
      tally.tasks++;
      tally.calls += r.calls;
      tally.held += r.held;
      tally.full += r.full;
      tally.gatewayBodies += r.calls - 1;
    }
  }
  const filename = archivedLead ? 'direct-pair-results.json' : 'results.json';
  const baseline = JSON.parse(await readFile(new URL(filename, import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(results).sort(), Object.keys(baseline).sort());
  for (const [library, study] of Object.entries(baseline)) {
    for (const [name] of controls) {
      const r = results[library][name],
        expected = (archivedLead ? study.exploratoryGpt4oLead : study.results)[name];
      assert.equal(r.tasks, study.tasks);
      for (const field of ['calls', 'held', 'full']) assert.equal(r[field], expected[field]);
    }
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await rm(root, { recursive: true });
}
