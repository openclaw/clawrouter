import {createHash} from 'node:crypto';
import {mkdir, open, realpath, rename, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {SpendLedger} from './fusion-agent-benchmark.mjs';
import {createGatewayCatalogPricing} from './fusion-gateway-pricing.mjs';
import {createGatewayTransport} from './fusion-gateway-transport.mjs';
import {createGatewayWorkerInvoker, drainGatewayWorkers} from './fusion-gateway-workers.mjs';
import {repairMessages} from './fusion-checked-text-repair.mjs';
import {runCheckedPeer} from './fusion-checked-text-peer.mjs';
import {runPublicCheckCascade} from './fusion-verified-workflow.mjs';

const help = 'node scripts/fusion-checked-text-cli.mjs --config job.json --out new-directory [--catalog catalog.json] [--base-url URL]';
const fields = new Set(['version', 'answerPath', 'messages', 'fallbackModel', 'maxCompletionTokens', 'budgetMicros', 'verifierModule', 'deadlineMs', 'corroboration', 'repairModel', 'repairInstruction']);
const text = value => typeof value === 'string' && value.trim().length > 0;
const fail = code => { throw new Error(code); };

async function readText(path, limit) {
  const file = await open(path, 'r');
  try {
    const st = await file.stat();
    if (!st.isFile() || st.size > limit) fail('invalid_checked_text_input');
    const bytes = Buffer.alloc(st.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const {bytesRead} = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== st.size) fail('invalid_checked_text_input');
    return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes.subarray(0, offset));
  } finally { await file.close(); }
}

function ordinaryModel(value) {
  return text(value) && value.length <= 256 && /^[A-Za-z0-9_.:-]+\/[A-Za-z0-9_./:-]+$/.test(value)
    && !value.startsWith('clawrouter/');
}

function validate(job) {
  const repair = job?.repairModel !== undefined;
  if (!job || Object.keys(job).some(k => !fields.has(k)) || job.version !== 1
    || !text(job.answerPath) || !text(job.verifierModule) || !job.verifierModule.endsWith('.mjs')
    || (repair && (!ordinaryModel(job.repairModel) || job.corroboration !== undefined))
    || (job.repairInstruction !== undefined && (!repair || !text(job.repairInstruction) || job.repairInstruction.length > 512))
    || ((!repair || job.fallbackModel !== undefined) && !ordinaryModel(job.fallbackModel))
    || (job.corroboration !== undefined && (!job.corroboration || Object.keys(job.corroboration).length !== 2
      || !ordinaryModel(job.corroboration.peerModel) || !Number.isSafeInteger(job.corroboration.probeCount)
      || job.corroboration.probeCount < 1))
    || !Array.isArray(job.messages) || !job.messages.length || job.messages.some(m => !m
      || Object.keys(m).length !== 2 || !['user', 'assistant', 'developer', 'system'].includes(m.role) || typeof m.content !== 'string')
    || !Number.isSafeInteger(job.maxCompletionTokens) || job.maxCompletionTokens < 1
    || !Number.isSafeInteger(job.budgetMicros) || job.budgetMicros < 0
    || (job.deadlineMs !== undefined && (!Number.isSafeInteger(job.deadlineMs) || job.deadlineMs < 1 || job.deadlineMs > 1800000))) {
    fail('invalid_checked_text_job');
  }
}

export async function runCheckedText({configPath, outputDirectory, catalogPath, baseUrl, apiKey, fetcher = fetch, signal}) {
  if (!text(configPath) || !text(outputDirectory)) fail('invalid_checked_text_job');
  const job = JSON.parse(await readText(configPath, 1048576));
  validate(job);
  const dir = dirname(resolve(configPath));
  const original = await readText(resolve(dir, job.answerPath), 1048576);
  const verifierPath = await realpath(resolve(dir, job.verifierModule));
  const verifierSource = await readText(verifierPath, 524288);
  const verifierUrl = pathToFileURL(verifierPath);
  verifierUrl.searchParams.set('sha256', createHash('sha256').update(verifierSource).digest('hex'));
  const {verify, probe, repairFeedback} = await import(verifierUrl.href);
  if (typeof verify !== 'function' || (job.corroboration && typeof probe !== 'function') ||
      (job.repairModel && typeof repairFeedback !== 'function') || await readText(verifierPath, 524288) !== verifierSource) fail('invalid_checked_text_verifier');

  const out = resolve(outputDirectory);
  try { await mkdir(out, {mode: 0o700}); }
  catch (error) { if (error.code === 'EEXIST') fail('checked_text_output_exists'); throw error; }
  async function save(name, contents) {
    const path = resolve(out, name);
    await writeFile(path + '.next', contents, {flag: 'wx', mode: 0o600});
    await rename(path + '.next', path);
  }
  const costs = {trialBudgetMicros: job.budgetMicros, campaignBudgetMicros: job.budgetMicros, priorCostMicros: 0};
  const ledger = new SpendLedger(costs, () => save('ledger.json', JSON.stringify({
    budgetMicros: job.budgetMicros, blocked: ledger.blocked, spentOrReservedMicros: ledger.total(), attempts: ledger.attempts,
  }) + '\n'));
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), job.deadlineMs ?? 900000);
  try {
    await ledger.persist();
    const activeSignal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
    let pricing;
    async function generate({phase = 'fallback', model, messages = job.messages, signal}) {
      if (!pricing) {
        if (!text(catalogPath)) fail('checked_text_catalog_required');
        const catalog = JSON.parse(await readText(catalogPath, 16777216));
        const models = [...new Set([job.corroboration?.peerModel, job.repairModel, job.fallbackModel].filter(Boolean))];
        pricing = createGatewayCatalogPricing({catalog, models});
      }
      const field = pricing.pins.find(pin => pin.model === model).outputTokenLimit?.field;
      const transport = createGatewayTransport({baseUrl, apiKey, fetcher, outputTokenField: field ?? 'max_completion_tokens'});
      const invoke = createGatewayWorkerInvoker({transport, ledger, trialId: 'text-fallback', quote: pricing.quote, estimate: pricing.estimate});
      signal.throwIfAborted();
      const group = await invoke([{id: phase, body: {model, messages, max_completion_tokens: job.maxCompletionTokens}}], {signal});
      const receipt = group.receipts[0].receipt;
      return {artifact: receipt.disposition === 'complete' ? receipt.content : null, costMicros: group.costMicros};
    }
    const result = job.corroboration
      ? await runCheckedPeer({original, job, verify, probe, generate, signal:activeSignal})
      : await runPublicCheckCascade({
        artifact: original, models: [job.repairModel, job.fallbackModel].filter(Boolean), deadlineMs: job.deadlineMs, signal:activeSignal,
        reportCheckChanges: true, verify: ({artifact, signal}) => verify(artifact,{signal}),
        async invoke(leg) {
          if (!job.repairModel || leg.attempt !== 1) return generate(leg);
          const feedback = await repairFeedback(original, {signal: leg.signal});
          leg.signal.throwIfAborted();
          return generate({...leg, phase: 'repair', messages: repairMessages(job.messages, original, feedback, job.repairInstruction)});
        },
      });
    const {artifact, ...selection} = result;
    const passed = result.passed ?? Object.values(result.checks).every(Boolean);
    await save('answer.txt', artifact);
    await save('result.json', JSON.stringify({passed, ...selection}) + '\n');
    return {passed, selectedAttempt: result.selectedAttempt, fallbackCalls: result.steps.length, estimatedFallbackCostMicros: result.costMicros};
  } finally {
    clearTimeout(timer);
    await drainGatewayWorkers(ledger);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const {values} = parseArgs({options: {config: {type: 'string'}, out: {type: 'string'}, catalog: {type: 'string'},
      'base-url': {type: 'string'}, help: {type: 'boolean'}}});
    if (values.help) console.log(help);
    else {
      const summary = await runCheckedText({configPath: values.config, outputDirectory: values.out, catalogPath: values.catalog,
        baseUrl: values['base-url'] ?? process.env.CLAWROUTER_BASE_URL, apiKey: process.env.CLAWROUTER_API_KEY, signal: controller.signal});
      console.log(JSON.stringify(summary));
      if (!summary.passed) process.exitCode = 1;
    }
  } catch (error) {
    const known = ['invalid_checked_text_job', 'invalid_checked_text_input', 'invalid_checked_text_verifier', 'invalid_checked_text_feedback',
      'checked_text_output_exists', 'checked_text_catalog_required', 'gateway_group_reservation_failed', 'gateway_group_accounting_failed'];
    console.error(JSON.stringify({error: known.includes(error?.message) ? error.message : 'checked_text_failed'}));
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
