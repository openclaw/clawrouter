import {createHash} from 'node:crypto';
import {mkdir, readFile, realpath, rename, stat, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {SpendLedger} from './fusion-agent-benchmark.mjs';
import {createGatewayCatalogPricing} from './fusion-gateway-pricing.mjs';
import {createGatewayMessagesPricing} from './fusion-gateway-messages-pricing.mjs';
import {createGatewayMessagesTransport} from './fusion-gateway-messages-transport.mjs';
import {runGatewayMentoredRepair} from './fusion-gateway-mentored-repair.mjs';
import {runGatewayScopedRepair} from './fusion-gateway-scoped-repair.mjs';
import {createGatewayTransport} from './fusion-gateway-transport.mjs';
import {drainGatewayWorkers} from './fusion-gateway-workers.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const optionNames = ['maxCompletionTokens', 'reasoningEffort', 'deadlineMs', 'relocateUniqueSearch', 'completeLineIndentation',
  'editFormat', 'preserveLineBoundaries', 'repairWorkerOnCompileFailure', 'repairWorkerOnTestFailure', 'repairWorkerOnAdmissionFailure', 'maxWorkerRepairs', 'workerRepairSource', 'requireCompilerVerification'];
const configNames = ['version', 'root', 'files', 'contextFiles', 'workers', 'fallbackModel', 'workerRepairModel', 'workerRepairReasoningEffort',
  'instruction', 'expectedTests', 'budget', 'verifierModule', 'options', 'nativeMessages', 'mentor'];
const fail = code => { throw new Error(code); };
const relative = path => typeof path === 'string' && path.length > 0 && !isAbsolute(path)
  && !/^[A-Za-z]:|[\\\0\r\n]/.test(path) && path.split('/').every(part => part && part !== '.' && part !== '..');
const safeErrors = new Set(['invalid_scoped_config', 'scoped_input_too_large', 'scoped_source_escape',
  'invalid_scoped_catalog', 'invalid_scoped_gateway', 'invalid_scoped_verifier', 'scoped_output_exists', 'scoped_repair_aborted']);

async function bytes(path, limit) {
  const info = await stat(path);
  if (!info.isFile() || info.size > limit) fail('scoped_input_too_large');
  const value = await readFile(path);
  if (value.length > limit) fail('scoped_input_too_large');
  return value;
}

function validateConfig(config) {
  if (!object(config) || Object.keys(config).some(key => !configNames.includes(key)) || config.version !== 1
    || config.root !== undefined && typeof config.root !== 'string'
    || config.nativeMessages !== undefined && typeof config.nativeMessages !== 'boolean'
    || config.workerRepairReasoningEffort !== undefined && config.workerRepairReasoningEffort !== null && !['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(config.workerRepairReasoningEffort)
    || !Array.isArray(config.files) || !config.files.length || config.files.length > 8 || !config.files.every(relative)
    || config.contextFiles !== undefined && (!Array.isArray(config.contextFiles) || config.contextFiles.length > 32
      || !config.contextFiles.every(relative)) || !Array.isArray(config.workers) || !config.workers.length
    || typeof config.verifierModule !== 'string' || !config.verifierModule.endsWith('.mjs')
    || !object(config.budget) || Object.keys(config.budget).sort().join(',') !== 'campaignBudgetMicros,priorCostMicros,trialBudgetMicros'
    || !Object.values(config.budget).every(count) || !config.budget.trialBudgetMicros
    || config.budget.trialBudgetMicros > config.budget.campaignBudgetMicros - config.budget.priorCostMicros
    || config.options?.workerRepairSource !== undefined && !['original', 'candidate'].includes(config.options.workerRepairSource)
    || config.options?.completeLineIndentation !== undefined && typeof config.options.completeLineIndentation !== 'boolean'
    || config.options?.requireCompilerVerification !== undefined && typeof config.options.requireCompilerVerification !== 'boolean'
    || config.options?.maxWorkerRepairs !== undefined && (!Number.isSafeInteger(config.options.maxWorkerRepairs)
      || config.options.maxWorkerRepairs < 1 || config.options.maxWorkerRepairs > 8)
    || config.options !== undefined && (!object(config.options) || Object.keys(config.options).some(key => !optionNames.includes(key)))) {
    fail('invalid_scoped_config');
  }
  if (config.mentor !== undefined) {
    const mentor = config.mentor;
    const names = ['model', 'workerModel', 'editFormat', 'maxContextBytes', 'contextMode', 'normalizeFindingIndentation', 'revisionContextLines', 'maxRevisionContextBytes', 'maxCompletionTokens', 'maxMentorCompletionTokens', 'reasoningEffort', 'workerReasoningEffort', 'maxRepairAttempts'];
    const model = value => typeof value === 'string' && value.trim() && value.length <= 256;
    const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
    const effort = value => value === null || ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(value);
    const editFormat = mentor?.editFormat ?? config.options?.editFormat ?? 'anchored';
    if (!object(mentor) || Object.keys(mentor).some(key => !names.includes(key))
      || !model(mentor.model) || !model(mentor.workerModel) || config.options?.requireCompilerVerification !== true
      || editFormat !== 'full-file' && config.options?.preserveLineBoundaries === true && editFormat !== 'line-range'
      || editFormat !== 'full-file' && config.options?.completeLineIndentation === true && editFormat !== 'anchored'
      || mentor.editFormat !== undefined && !['anchored', 'line-range', 'full-file'].includes(mentor.editFormat)
      || mentor.editFormat === 'full-file' && mentor.revisionContextLines !== undefined && mentor.revisionContextLines !== null
      || mentor.maxRevisionContextBytes !== undefined && mentor.maxRevisionContextBytes !== null
        && !integer(mentor.maxRevisionContextBytes, 512, 131072)
      || mentor.revisionContextLines !== undefined && mentor.revisionContextLines !== null
        && (!integer(mentor.revisionContextLines, 0, 20) || config.options?.relocateUniqueSearch === true)
      || mentor.normalizeFindingIndentation !== undefined && typeof mentor.normalizeFindingIndentation !== 'boolean'
      || mentor.contextMode !== undefined && !['changed-regions', 'prefer-full-after'].includes(mentor.contextMode)
      || mentor.maxContextBytes !== undefined && !integer(mentor.maxContextBytes, 512, 131072)
      || mentor.maxCompletionTokens !== undefined && !integer(mentor.maxCompletionTokens, 1, 32768)
      || mentor.maxMentorCompletionTokens !== undefined && mentor.maxMentorCompletionTokens !== null
        && !integer(mentor.maxMentorCompletionTokens, 1, 32768)
      || mentor.maxRepairAttempts !== undefined && ![0, 1].includes(mentor.maxRepairAttempts)
      || mentor.reasoningEffort !== undefined && !effort(mentor.reasoningEffort)
      || mentor.workerReasoningEffort !== undefined && !effort(mentor.workerReasoningEffort)
      || config.nativeMessages && [[mentor.model, mentor.reasoningEffort === undefined ? 'low' : mentor.reasoningEffort],
        [mentor.workerModel, mentor.workerReasoningEffort === undefined ? 'medium' : mentor.workerReasoningEffort]].some(([id, value]) =>
        id.startsWith('anthropic/') && value !== null && !['low', 'medium', 'high'].includes(value))) fail('invalid_scoped_config');
  }
  const paths = [...config.files, ...(config.contextFiles ?? [])];
  if (new Set(paths).size !== paths.length) fail('invalid_scoped_config');
}

export async function runScopedRepairFromConfig({configPath, catalogPath, outputDirectory, baseUrl, apiKey,
  signal, fetcher = fetch}) {
  signal?.throwIfAborted();
  if (![configPath, catalogPath, outputDirectory].every(path => typeof path === 'string' && path.length)) fail('invalid_scoped_config');
  const configFile = await realpath(configPath), configBytes = await bytes(configFile, 65536);
  const catalogBytes = await bytes(catalogPath, 8 * 1024 * 1024);
  let config;
  try { config = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(configBytes)); }
  catch { fail('invalid_scoped_config'); }
  validateConfig(config);
  const root = await realpath(resolve(dirname(configFile), config.root ?? '.'));
  if (!(await stat(root)).isDirectory()) fail('invalid_scoped_config');
  let sourceBytes = 0;
  const readSource = async path => {
    const file = await realpath(resolve(root, path));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) fail('scoped_source_escape');
    const value = await bytes(file, 524288);
    sourceBytes += value.length;
    if (sourceBytes > 524288) fail('scoped_input_too_large');
    return {path, content: new TextDecoder('utf-8', {fatal: true}).decode(value)};
  };
  const originals = [];
  for (const path of config.files) originals.push(await readSource(path));
  const contextFiles = [];
  for (const path of config.contextFiles ?? []) contextFiles.push(await readSource(path));
  const models = [...new Set([...config.workers.map(worker => worker?.model), config.fallbackModel,
    ...(config.workerRepairModel === undefined ? [] : [config.workerRepairModel]),
    ...(config.mentor ? [config.mentor.model, config.mentor.workerModel] : [])])];
  let pricing, transport, catalog, nativeModels, ordinaryModels;
  const modelPrices = new Map();
  try {
    catalog = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(catalogBytes));
    nativeModels = config.nativeMessages ? models.filter(model => typeof model === 'string' && model.startsWith('anthropic/')) : [];
    ordinaryModels = models.filter(model => !nativeModels.includes(model));
    for (const [selected, create] of [[ordinaryModels, createGatewayCatalogPricing], [nativeModels, createGatewayMessagesPricing]]) {
      if (!selected.length) continue;
      const price = create({catalog, models: selected});
      for (const model of selected) modelPrices.set(model, price);
    }
    if (modelPrices.size !== models.length || models.length > 8) fail('invalid_scoped_catalog');
    pricing = {costBasis: 'gateway_client_estimate',
      pins: [...new Set(modelPrices.values())].flatMap(price => price.pins),
      quote: handle => modelPrices.get(handle.model).quote(handle),
      estimate: receipt => modelPrices.get(receipt.model).estimate(receipt)};
  } catch { fail('invalid_scoped_catalog'); }
  try {
    const ordinary = ordinaryModels.length ? createGatewayTransport({baseUrl, apiKey, fetcher}) : null;
    const native = nativeModels.length ? createGatewayMessagesTransport({baseUrl, apiKey, fetcher, catalog, models: nativeModels}) : null;
    const handles = new WeakMap();
    transport = {
      prepare(body) {
        const adapter = nativeModels.includes(body.model) ? native : ordinary;
        if (!adapter) fail('invalid_scoped_gateway');
        const handle = adapter.prepare(body);
        handles.set(handle, adapter);
        return handle;
      },
      send(handle, options) {
        const adapter = handles.get(handle);
        if (!adapter) fail('invalid_scoped_gateway');
        handles.delete(handle);
        return adapter.send(handle, options);
      },
    };
  } catch { fail('invalid_scoped_gateway'); }
  const verifierPath = await realpath(resolve(dirname(configFile), config.verifierModule));
  const verifierHash = hash(await bytes(verifierPath, 524288));
  const verifierUrl = pathToFileURL(verifierPath); verifierUrl.searchParams.set('sha256', verifierHash);
  let verifier;
  try { verifier = await import(verifierUrl.href); }
  catch { fail('invalid_scoped_verifier'); }
  if (typeof verifier.verify !== 'function' || hash(await bytes(verifierPath, 524288)) !== verifierHash) fail('invalid_scoped_verifier');
  const output = resolve(outputDirectory);
  try { await mkdir(output, {mode: 0o700}); }
  catch (error) { if (error.code === 'EEXIST') fail('scoped_output_exists'); throw error; }
  const save = async (name, value) => {
    const next = resolve(output, name + '.next');
    await writeFile(next, JSON.stringify(value, null, 2) + '\n', {flag: 'wx', mode: 0o600});
    await rename(next, resolve(output, name));
  };
  const expectedDigests = Object.fromEntries(originals.map(file => [file.path, hash(file.content)]));
  let ledger;
  const persist = async () => {
    await writeFile(resolve(output, 'ledger.next'), JSON.stringify({version: 1, budget: config.budget,
      blocked: ledger.blocked, spentOrReservedMicros: config.budget.priorCostMicros + ledger.total(),
      attempts: ledger.attempts}, null, 2) + '\n', {mode: 0o600});
    await rename(resolve(output, 'ledger.next'), resolve(output, 'ledger.json'));
  };
  ledger = new SpendLedger(config.budget, persist);
  const pending = new Set();
  const verify = (files, context) => {
    const running = Promise.resolve().then(() => verifier.verify(files, {...context, root, expectedTests: config.expectedTests}));
    pending.add(running);
    running.finally(() => pending.delete(running)).catch(() => {});
    return running;
  };
  try {
    await persist();
    await save('inputs.json', {version: 1, configSha256: hash(configBytes), catalogSha256: hash(catalogBytes),
      verifierSha256: verifierHash, sourceDigests: expectedDigests,
      contextDigests: Object.fromEntries(contextFiles.map(file => [file.path, hash(file.content)])), pricingPins: pricing.pins});
    let result = await runGatewayScopedRepair({...(config.options ?? {}), transport, pricing, ledger, trialId: 'scoped-cli',
      task: {editPaths: config.files}, originals, contextFiles, expectedDigests, instruction: config.instruction,
      workers: config.workers, fallbackModel: config.fallbackModel, workerRepairModel: config.workerRepairModel,
      workerRepairReasoningEffort: config.workerRepairReasoningEffort,
      expectedTests: config.expectedTests, verify, signal});
    if (config.mentor && result.passed) {
      const settings = config.mentor, fullFile = settings.editFormat === 'full-file';
      const reviewed = await runGatewayMentoredRepair({transport, pricing, ledger, trialId: 'scoped-cli-mentor',
        task: {editPaths: config.files}, originals, files: result.files, initialCostMicros: result.costMicros,
        instruction: config.instruction, models: {mentor: settings.model, worker: settings.workerModel},
        expectedTests: config.expectedTests, verify, signal, maxContextBytes: settings.maxContextBytes, contextMode: settings.contextMode,
        normalizeFindingIndentation: settings.normalizeFindingIndentation, revisionContextLines: settings.revisionContextLines,
        maxRevisionContextBytes: settings.maxRevisionContextBytes,
        editFormat: settings.editFormat ?? config.options?.editFormat,
        preserveLineBoundaries: fullFile ? false : config.options?.preserveLineBoundaries,
        maxCompletionTokens: settings.maxCompletionTokens, maxMentorCompletionTokens: settings.maxMentorCompletionTokens,
        mentorReasoningEffort: settings.reasoningEffort,
        workerReasoningEffort: settings.workerReasoningEffort, maxRepairAttempts: settings.maxRepairAttempts,
        deadlineMs: config.options?.deadlineMs, relocateUniqueSearch: fullFile ? false : config.options?.relocateUniqueSearch,
        completeLineIndentation: fullFile ? false : config.options?.completeLineIndentation});
      const {files, ...mentor} = reviewed;
      result = {...result, passed: reviewed.passed, files, costMicros: reviewed.costMicros, mentor};
    }
    await drainGatewayWorkers(ledger);
    await Promise.allSettled([...pending]);
    await persist();
    await save('result.json', {...result, sourceDigests: expectedDigests});
    return {passed: result.passed, costMicros: result.costMicros,
      spentOrReservedMicros: config.budget.priorCostMicros + ledger.total(), attempts: ledger.attempts.length,
      costBasis: result.costBasis, ...(config.mentor ? {reviewStatus: result.mentor?.reviewStatus ?? 'not-run'} : {})};
  } catch (error) {
    await drainGatewayWorkers(ledger);
    await Promise.allSettled([...pending]);
    await persist();
    const code = signal?.aborted ? 'scoped_repair_aborted' : safeErrors.has(error?.message) ? error.message : 'scoped_repair_failed';
    await save('failure.json', {error: code, blocked: ledger.blocked,
      spentOrReservedMicros: config.budget.priorCostMicros + ledger.total()});
    throw new Error(code);
  }
}

export function scopedRepairArguments(args) {
  const names = {'--config': 'configPath', '--catalog': 'catalogPath', '--out': 'outputDirectory', '--base-url': 'baseUrl'};
  const result = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = names[args[i]];
    if (!name || result[name] !== undefined || !args[i + 1] || args[i + 1].startsWith('--')) fail('invalid_scoped_config');
    result[name] = args[i + 1];
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const controller = new AbortController();
  let interruptedExitCode = 130;
  const interrupt = () => { interruptedExitCode = 130; controller.abort(); };
  const terminate = () => { interruptedExitCode = 143; controller.abort(); };
  process.once('SIGINT', interrupt); process.once('SIGTERM', terminate);
  try {
    if (process.argv.slice(2).join(' ') === '--help') {
      console.log('node scripts/fusion-scoped-repair-cli.mjs --config job.json --catalog catalog.json --out new-directory [--base-url URL]');
    } else {
      const args = scopedRepairArguments(process.argv.slice(2));
      const summary = await runScopedRepairFromConfig({...args, baseUrl: args.baseUrl ?? process.env.CLAWROUTER_BASE_URL,
        apiKey: process.env.CLAWROUTER_API_KEY, signal: controller.signal});
      console.log(JSON.stringify(summary));
      if (!summary.passed) process.exitCode = 1;
    }
  } catch (error) {
    console.error(JSON.stringify({error: safeErrors.has(error?.message) ? error.message : 'scoped_repair_failed'}));
    process.exitCode = controller.signal.aborted ? interruptedExitCode : 1;
  } finally {
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', terminate);
  }
}
