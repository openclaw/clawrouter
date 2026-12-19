import {createHash} from 'node:crypto';
import {mkdir, readFile, realpath, rename, stat, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {readScopedRepairResume} from './fusion-scoped-repair-resume.mjs';
import {MAX_REVIEW_CONTEXT_BYTES} from './fusion-candidate-context.mjs';
import {SpendLedger} from './fusion-agent-benchmark.mjs';
import {createGatewayCatalogPricing} from './fusion-gateway-pricing.mjs';
import {createGatewayMessagesPricing} from './fusion-gateway-messages-pricing.mjs';
import {createGatewayMessagesTransport} from './fusion-gateway-messages-transport.mjs';
import {runGatewayMentoredRepair} from './fusion-gateway-mentored-repair.mjs';
import {goDependencyContext, validateGoContextInventory} from './fusion-go-context.mjs';
import {IncompleteGatewayVerificationError, runGatewayScopedRepair} from './fusion-gateway-scoped-repair.mjs';
import {runGatewaySequentialRepair} from './fusion-gateway-sequential-repair.mjs';
import {runGatewaySequentialFallback} from './fusion-gateway-sequential-fallback.mjs';
import {runGatewaySourceDiscovery} from './fusion-gateway-discovery.mjs';
import {createDiscoveryRepairPlan} from './fusion-discovery-handoff.mjs';
import {createGatewayTransport} from './fusion-gateway-transport.mjs';
import {drainGatewayWorkers} from './fusion-gateway-workers.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const optionNames = ['maxCompletionTokens', 'reasoningEffort', 'deadlineMs', 'relocateUniqueSearch', 'completeLineIndentation', 'completePartialLineIndentation', 'recoverSearchLabels',
  'editFormat', 'initialStrategy', 'initialOnly', 'preserveLineBoundaries', 'repairWorkerOnCompileFailure', 'repairWorkerOnTestFailure', 'repairWorkerOnAdmissionFailure', 'verifyCompletedWorkersOnTruncation', 'maxWorkerRepairs', 'maxWorkerRepairRounds', 'workerRepairSource', 'workerRepairOriginalContext', 'requireCompilerVerification'];
const configNames = ['version', 'root', 'files', 'contextFiles', 'resumeContextFiles', 'workers', 'fallbackModel', 'workerRepairModel', 'workerRepairReasoningEffort',
  'instruction', 'expectedTests', 'budget', 'resumeFrom', 'verifierModule', 'options', 'nativeMessages', 'mentor', 'discovery', 'outputTokenFields', 'goDependencyContext', 'sequential'];
const fail = code => { throw new Error(code); };
const relative = path => typeof path === 'string' && path.length > 0 && !isAbsolute(path)
  && !/^[A-Za-z]:|[\\\0\r\n]/.test(path) && path.split('/').every(part => part && part !== '.' && part !== '..');
const safeErrors = new Set(['invalid_scoped_config', 'scoped_input_too_large', 'scoped_source_escape',
  'invalid_scoped_catalog', 'invalid_scoped_gateway', 'invalid_scoped_verifier', 'scoped_output_exists', 'scoped_repair_aborted', 'invalid_scoped_resume']);

function goContextReceipt({contextFiles, added, ...selection}) {
  return {...selection, contextDigests: Object.fromEntries(contextFiles.map(file => [file.path, hash(file.content)])),
    added: added.map(({path, sha256, matchedNames}) => ({path, sha256, matchedNames}))};
}

async function bytes(path, limit) {
  const info = await stat(path);
  if (!info.isFile() || info.size > limit) fail('scoped_input_too_large');
  const value = await readFile(path);
  if (value.length > limit) fail('scoped_input_too_large');
  return value;
}

function validateDiscovery(config) {
  const discovery = config.discovery;
  const names = ['model', 'workerModel', 'modelInput', 'readOnlyPaths', 'maxTurns', 'maxPromptBytes',
    'maxCompletionTokens', 'maxResultBytes', 'maxSelectedBytes', 'deadlineMs', 'maxSourceBytes', 'readOnlyContext', 'reasoningEffort', 'fitTranscriptBudget', 'caseSensitiveSearch', 'splitSelectionWindows', 'finalSelectionMenu'];
  const model = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]+\/[A-Za-z0-9_./:-]+$/.test(value) && value.length <= 256;
  const input = discovery?.modelInput;
  if (!object(discovery) || !Array.isArray(config.files) || Object.keys(discovery).some(key => !names.includes(key))
    || !model(discovery.model) || !model(discovery.workerModel) || config.workers !== undefined
    || config.contextFiles !== undefined && (!Array.isArray(config.contextFiles) || config.contextFiles.length)
    || !object(input) || typeof input.instanceId !== 'string' || !input.instanceId.length || input.instanceId.length > 256
    || typeof input.repository !== 'string' || !input.repository.length || input.repository.length > 256
    || typeof input.baseCommit !== 'string' || !/^[a-f0-9]{40}$/.test(input.baseCommit)
    || !Array.isArray(input.issues) || !input.issues.length || input.issues.length > 100
    || input.issues.some(issue => !object(issue) || !Number.isSafeInteger(issue.number) || issue.number < 1
      || typeof issue.title !== 'string' || typeof issue.body !== 'string')
    || discovery.readOnlyPaths !== undefined && (!Array.isArray(discovery.readOnlyPaths)
      || new Set(discovery.readOnlyPaths).size !== discovery.readOnlyPaths.length
      || discovery.readOnlyPaths.some(path => !relative(path) || !config.files?.includes(path)))
    || discovery.readOnlyContext !== undefined && !['full', 'selected-windows'].includes(discovery.readOnlyContext)
    || ['fitTranscriptBudget', 'caseSensitiveSearch', 'splitSelectionWindows', 'finalSelectionMenu'].some(name =>
      discovery[name] !== undefined && typeof discovery[name] !== 'boolean')
    || discovery.reasoningEffort !== undefined && !['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(discovery.reasoningEffort)
    || !Number.isSafeInteger(config.expectedTests) || config.expectedTests < 1
    || typeof config.instruction !== 'string' || !config.instruction.trim() || Buffer.byteLength(config.instruction) > 32768) {
    fail('invalid_scoped_config');
  }
  for (const [name, min, max] of [['maxTurns', 1, 32], ['maxPromptBytes', 1024, 262144],
    ['maxCompletionTokens', 1, 8192], ['maxResultBytes', 1024, 65536], ['maxSelectedBytes', 1024, 262144],
    ['deadlineMs', 1, 1800000], ['maxSourceBytes', 1024, 524288]]) {
    if (discovery[name] !== undefined && (!Number.isSafeInteger(discovery[name]) || discovery[name] < min || discovery[name] > max)) {
      fail('invalid_scoped_config');
    }
  }
  const options = config.options ?? {};
  for (const name of ['relocateUniqueSearch', 'completeLineIndentation', 'completePartialLineIndentation', 'recoverSearchLabels', 'preserveLineBoundaries',
    'repairWorkerOnCompileFailure', 'repairWorkerOnTestFailure', 'repairWorkerOnAdmissionFailure', 'verifyCompletedWorkersOnTruncation', 'requireCompilerVerification']) {
    if (options[name] !== undefined && typeof options[name] !== 'boolean') fail('invalid_scoped_config');
  }
  if (options.maxCompletionTokens !== undefined && (!Number.isSafeInteger(options.maxCompletionTokens)
      || options.maxCompletionTokens < 1 || options.maxCompletionTokens > 32768)
    || options.deadlineMs !== undefined && (!Number.isSafeInteger(options.deadlineMs) || options.deadlineMs < 1 || options.deadlineMs > 1800000)
    || options.reasoningEffort !== undefined && options.reasoningEffort !== null
      && !['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(options.reasoningEffort)
    || options.editFormat !== undefined && !['anchored', 'line-range', 'full-file'].includes(options.editFormat)
    || options.preserveLineBoundaries === true && options.editFormat !== 'line-range'
    || options.completeLineIndentation === true && options.editFormat !== undefined && options.editFormat !== 'anchored') fail('invalid_scoped_config');
  if (config.nativeMessages === true) {
    if (discovery.model.startsWith('anthropic/')) fail('invalid_scoped_config');
    const initialEffort = options.reasoningEffort === undefined ? 'medium' : options.reasoningEffort;
    const repairEffort = config.workerRepairReasoningEffort === undefined ? initialEffort : config.workerRepairReasoningEffort;
    for (const [id, effort] of [[discovery.workerModel, initialEffort], [config.fallbackModel, initialEffort],
      [config.workerRepairModel ?? discovery.workerModel, repairEffort]]) {
      if (typeof id === 'string' && id.startsWith('anthropic/') && effort !== null
        && !['low', 'medium', 'high'].includes(effort)) fail('invalid_scoped_config');
    }
  }
}

function validateSequential(config) {
  const sequence = config.sequential;
  const names = ['id', 'path', 'model', 'instruction', 'expectedTests', 'reasoningEffort', 'maxCompletionTokens', 'sourceWindows'];
  const allowedOptions = ['maxCompletionTokens', 'reasoningEffort', 'deadlineMs', 'relocateUniqueSearch',
    'completeLineIndentation', 'completePartialLineIndentation', 'recoverSearchLabels', 'editFormat',
    'preserveLineBoundaries', 'requireCompilerVerification'];
  const model = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]+\/[A-Za-z0-9_./:-]+$/.test(value) && value.length <= 256;
  const effort = value => value === null || ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(value);
  const positive = value => Number.isSafeInteger(value) && value > 0;
  if (!object(sequence) || Object.keys(sequence).some(key => !['stages', 'fallback'].includes(key))
    || !Array.isArray(sequence.stages) || sequence.stages.length < 1 || sequence.stages.length > 8
    || !Array.isArray(config.files) || sequence.stages.length !== config.files.length
    || ['workers', 'fallbackModel', 'workerRepairModel', 'workerRepairReasoningEffort', 'mentor', 'discovery'].some(key => config[key] !== undefined)
    || config.goDependencyContext === true || config.options?.requireCompilerVerification !== true
    || Object.keys(config.options ?? {}).some(key => !allowedOptions.includes(key))
    || typeof config.instruction !== 'string' || !config.instruction.trim()
    || !positive(config.expectedTests)
    || config.options.maxCompletionTokens !== undefined && !positive(config.options.maxCompletionTokens)
    || config.options.deadlineMs !== undefined && (!positive(config.options.deadlineMs) || config.options.deadlineMs > 1800000)
    || config.options.reasoningEffort !== undefined && !effort(config.options.reasoningEffort)
    || sequence.stages.some(stage => !object(stage) || Object.keys(stage).some(key => !names.includes(key))
      || typeof stage.id !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(stage.id)
      || !relative(stage.path) || !config.files.includes(stage.path) || !model(stage.model)
      || typeof stage.instruction !== 'string' || !stage.instruction.trim()
      || Buffer.byteLength(config.instruction + '\n\n' + stage.instruction) > 32768
      || !positive(stage.expectedTests)
      || stage.reasoningEffort !== undefined && !effort(stage.reasoningEffort)
      || stage.maxCompletionTokens !== undefined && !positive(stage.maxCompletionTokens)
      || stage.sourceWindows !== undefined && (!Array.isArray(stage.sourceWindows) || !stage.sourceWindows.length || stage.sourceWindows.length > 32
        || stage.sourceWindows.some(window => !object(window) || Object.keys(window).sort().join(',') !== 'endLine,startLine'
          || !positive(window.startLine) || !positive(window.endLine) || window.endLine < window.startLine)))
    || new Set(sequence.stages.map(stage => stage.id)).size !== sequence.stages.length
    || new Set(sequence.stages.map(stage => stage.path)).size !== sequence.stages.length
    || sequence.stages.at(-1).expectedTests !== config.expectedTests) fail('invalid_scoped_config');
  if (sequence.fallback !== undefined) {
    const fallback = sequence.fallback;
    if (!object(fallback) || Object.keys(fallback).some(key => !['model', 'maxCompletionTokens', 'reasoningEffort'].includes(key))
      || !model(fallback.model)
      || fallback.maxCompletionTokens !== undefined && !positive(fallback.maxCompletionTokens)
      || fallback.reasoningEffort !== undefined && !effort(fallback.reasoningEffort)) fail('invalid_scoped_config');
    const value = fallback.reasoningEffort === undefined
      ? config.options.reasoningEffort === undefined ? 'medium' : config.options.reasoningEffort : fallback.reasoningEffort;
    if (config.nativeMessages && fallback.model.startsWith('anthropic/')
      && value !== null && !['low', 'medium', 'high'].includes(value)) fail('invalid_scoped_config');
  }
  if (config.nativeMessages && sequence.stages.some(stage => stage.model.startsWith('anthropic/') && (() => {
    const value = stage.reasoningEffort === undefined ? config.options.reasoningEffort ?? 'medium' : stage.reasoningEffort;
    return value !== null && !['low', 'medium', 'high'].includes(value);
  })())) fail('invalid_scoped_config');
}

function validateConfig(config) {
  if (!object(config)) fail('invalid_scoped_config');
  const discovering = config.discovery !== undefined;
  if (config.resumeFrom !== undefined && (typeof config.resumeFrom !== 'string' || !config.resumeFrom.length
    || config.options?.initialOnly !== true || !['original', 'candidate'].includes(config.options?.workerRepairSource)
    || discovering || config.mentor !== undefined || config.options?.initialStrategy === 'joint')) fail('invalid_scoped_config');
  if (config.options?.initialOnly !== undefined
    && (typeof config.options.initialOnly !== 'boolean'
      || config.options.initialOnly && (discovering || config.mentor !== undefined))) fail('invalid_scoped_config');
  if (config.options?.initialStrategy !== undefined
    && (!['scoped', 'joint'].includes(config.options.initialStrategy)
      || config.options.initialStrategy === 'joint' && (discovering || config.mentor !== undefined))) fail('invalid_scoped_config');
  const sequential = config.sequential !== undefined;
  if (sequential) validateSequential(config);
  if (discovering) validateDiscovery(config);
  if (Object.keys(config).some(key => !configNames.includes(key)) || config.version !== 1
    || config.root !== undefined && typeof config.root !== 'string'
    || config.nativeMessages !== undefined && typeof config.nativeMessages !== 'boolean'
    || config.outputTokenFields !== undefined && (!object(config.outputTokenFields)
      || Object.keys(config.outputTokenFields).length > 8
      || Object.entries(config.outputTokenFields).some(([model, field]) =>
        !/^[A-Za-z0-9_.:-]+\/[A-Za-z0-9_./:-]+$/.test(model) || model.length > 256
        || !['max_completion_tokens', 'max_tokens'].includes(field)))
    || config.workerRepairReasoningEffort !== undefined && config.workerRepairReasoningEffort !== null && !['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(config.workerRepairReasoningEffort)
    || !Array.isArray(config.files) || !config.files.length || config.files.length > (discovering ? 10000 : 8) || !config.files.every(relative)
    || config.contextFiles !== undefined && (!Array.isArray(config.contextFiles) || config.contextFiles.length > 32
      || !config.contextFiles.every(relative)) || !discovering && !sequential && (!Array.isArray(config.workers) || !config.workers.length)
    || typeof config.verifierModule !== 'string' || !config.verifierModule.endsWith('.mjs')
    || !object(config.budget) || Object.keys(config.budget).sort().join(',') !== 'campaignBudgetMicros,priorCostMicros,trialBudgetMicros'
    || !Object.values(config.budget).every(count) || !config.budget.trialBudgetMicros
    || config.budget.trialBudgetMicros > config.budget.campaignBudgetMicros - config.budget.priorCostMicros
    || config.options?.editFormat !== undefined && !['anchored', 'line-range', 'full-file'].includes(config.options.editFormat)
    || config.options?.editFormat === 'full-file' && (discovering || config.options?.relocateUniqueSearch === true
      || config.options?.completeLineIndentation === true || config.options?.preserveLineBoundaries === true)
    || config.options?.workerRepairSource !== undefined && !['original', 'candidate'].includes(config.options.workerRepairSource)
    || config.options?.workerRepairOriginalContext !== undefined && typeof config.options.workerRepairOriginalContext !== 'boolean'
    || config.options?.workerRepairOriginalContext === true && config.options?.workerRepairSource !== 'candidate'
    || config.options?.completeLineIndentation !== undefined && typeof config.options.completeLineIndentation !== 'boolean'
    || config.options?.completePartialLineIndentation !== undefined && typeof config.options.completePartialLineIndentation !== 'boolean'
    || config.options?.completePartialLineIndentation === true && config.options?.editFormat !== undefined && config.options?.editFormat !== 'anchored'
    || config.options?.recoverSearchLabels !== undefined && typeof config.options.recoverSearchLabels !== 'boolean'
    || config.options?.recoverSearchLabels === true && config.options?.editFormat !== undefined && config.options?.editFormat !== 'anchored'
    || config.options?.requireCompilerVerification !== undefined && typeof config.options.requireCompilerVerification !== 'boolean'
    || config.options?.verifyCompletedWorkersOnTruncation !== undefined && typeof config.options.verifyCompletedWorkersOnTruncation !== 'boolean'
    || config.options?.maxWorkerRepairs !== undefined && (!Number.isSafeInteger(config.options.maxWorkerRepairs)
      || config.options.maxWorkerRepairs < 1 || config.options.maxWorkerRepairs > 8)
    || config.options?.maxWorkerRepairRounds !== undefined && (!Number.isSafeInteger(config.options.maxWorkerRepairRounds)
      || config.options.maxWorkerRepairRounds < 1 || config.options.maxWorkerRepairRounds > 3)
    || config.options !== undefined && (!object(config.options) || Object.keys(config.options).some(key => !optionNames.includes(key)))) {
    fail('invalid_scoped_config');
  }
  if (config.goDependencyContext !== undefined && typeof config.goDependencyContext !== 'boolean'
    || config.goDependencyContext === true && !config.discovery) fail('invalid_scoped_config');
  if (config.mentor !== undefined) {
    const mentor = config.mentor;
    const names = ['model', 'workerModel', 'when', 'editFormat', 'maxContextBytes', 'contextMode', 'normalizeFindingIndentation', 'relocateUniqueFindingQuotes', 'revisionContextLines', 'maxRevisionContextBytes', 'maxCompletionTokens', 'maxMentorCompletionTokens', 'reasoningEffort', 'workerReasoningEffort', 'maxRepairAttempts', 'retainVerifiedOnCreditError'];
    const model = value => typeof value === 'string' && value.trim() && value.length <= 256;
    const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
    const effort = value => value === null || ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(value);
    const editFormat = mentor?.editFormat ?? config.options?.editFormat ?? 'anchored';
    if (!object(mentor) || Object.keys(mentor).some(key => !names.includes(key))
      || !model(mentor.model) || !model(mentor.workerModel) || config.options?.requireCompilerVerification !== true
      || mentor.when !== undefined && !['passed', 'failed'].includes(mentor.when)
      || editFormat !== 'full-file' && config.options?.preserveLineBoundaries === true && editFormat !== 'line-range'
      || editFormat !== 'full-file' && config.options?.completeLineIndentation === true && editFormat !== 'anchored'
      || mentor.editFormat !== undefined && !['anchored', 'line-range', 'full-file'].includes(mentor.editFormat)
      || editFormat === 'full-file' && mentor.revisionContextLines !== undefined && mentor.revisionContextLines !== null
      || mentor.maxRevisionContextBytes !== undefined && mentor.maxRevisionContextBytes !== null
        && !integer(mentor.maxRevisionContextBytes, 512, MAX_REVIEW_CONTEXT_BYTES)
      || mentor.revisionContextLines !== undefined && mentor.revisionContextLines !== null
        && (!integer(mentor.revisionContextLines, 0, 20) || config.options?.relocateUniqueSearch === true)
      || mentor.retainVerifiedOnCreditError !== undefined && typeof mentor.retainVerifiedOnCreditError !== 'boolean'
      || mentor.relocateUniqueFindingQuotes !== undefined && typeof mentor.relocateUniqueFindingQuotes !== 'boolean'
      || mentor.normalizeFindingIndentation !== undefined && typeof mentor.normalizeFindingIndentation !== 'boolean'
      || mentor.contextMode !== undefined && !['changed-regions', 'prefer-full-after', 'full-after-only'].includes(mentor.contextMode)
      || mentor.maxContextBytes !== undefined && !integer(mentor.maxContextBytes, 512, MAX_REVIEW_CONTEXT_BYTES)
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
  const addedContext = config.resumeContextFiles;
  if (addedContext !== undefined && (config.resumeFrom === undefined || !Array.isArray(addedContext)
    || addedContext.length + (config.contextFiles?.length ?? 0) > 32 || !addedContext.every(relative))) fail('invalid_scoped_config');
  const paths = [...config.files, ...(config.contextFiles ?? []), ...(addedContext ?? [])];
  if (new Set(paths).size !== paths.length) fail('invalid_scoped_config');
}

export async function runScopedRepairFromConfig({configPath, catalogPath, outputDirectory, baseUrl, apiKey,
  signal, fetcher = fetch}) {
  signal?.throwIfAborted();
  if (![configPath, catalogPath, outputDirectory].every(path => typeof path === 'string' && path.length)) fail('invalid_scoped_config');
  const configFile = await realpath(configPath), configBytes = await bytes(configFile, 1048576);
  const catalogBytes = await bytes(catalogPath, 8 * 1024 * 1024);
  let config;
  try { config = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(configBytes)); }
  catch { fail('invalid_scoped_config'); }
  validateConfig(config);
  if (!config.discovery && configBytes.length > 65536) fail('scoped_input_too_large');
  const executionSignal = config.discovery || config.sequential
    ? AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(config.options?.deadlineMs ?? 300000)]) : signal;
  const root = await realpath(resolve(dirname(configFile), config.root ?? '.'));
  if (!(await stat(root)).isDirectory()) fail('invalid_scoped_config');
  let sourceBytes = 0;
  const readSource = async path => {
    const file = await realpath(resolve(root, path));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) fail('scoped_source_escape');
    const value = await bytes(file, 524288);
    sourceBytes += value.length;
    if (sourceBytes > (config.discovery ? 128 * 1024 * 1024 : 524288)) fail('scoped_input_too_large');
    return {path, content: new TextDecoder('utf-8', {fatal: true}).decode(value)};
  };
  let originals = [];
  for (const path of config.files) originals.push(await readSource(path));
  const repositoryFiles = originals;
  if (config.goDependencyContext) validateGoContextInventory(repositoryFiles);
  let contextFiles = [];
  for (const path of config.contextFiles ?? []) contextFiles.push(await readSource(path));
  const resume = config.resumeFrom === undefined ? null : await readScopedRepairResume({
    directory: resolve(dirname(configFile), config.resumeFrom), originals, contextFiles, budget: config.budget});
  for (const path of config.resumeContextFiles ?? []) contextFiles.push(await readSource(path));
  const models = config.sequential ? [...new Set([...config.sequential.stages.map(stage => stage.model),
    ...(config.sequential.fallback ? [config.sequential.fallback.model] : [])])]
    : [...new Set([...(config.discovery ? [config.discovery.model, config.discovery.workerModel] : config.workers.map(worker => worker?.model)), config.fallbackModel,
      ...(config.workerRepairModel === undefined ? [] : [config.workerRepairModel]),
      ...(config.mentor ? [config.mentor.model, config.mentor.workerModel] : [])])];
  if (Object.keys(config.outputTokenFields ?? {}).some(model => !models.includes(model)
    || config.nativeMessages && model.startsWith('anthropic/'))) fail('invalid_scoped_config');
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
    const ordinary = new Map();
    for (const model of ordinaryModels) {
      const declared = pricing.pins.find(pin => pin.model === model).outputTokenLimit?.field;
      const configured = config.outputTokenFields?.[model];
      if (declared && configured && configured !== declared) fail('invalid_scoped_gateway');
      ordinary.set(model, createGatewayTransport({baseUrl, apiKey, fetcher,
        outputTokenField: declared ?? configured ?? 'max_completion_tokens'}));
    }
    const native = nativeModels.length ? createGatewayMessagesTransport({baseUrl, apiKey, fetcher, catalog, models: nativeModels}) : null;
    const handles = new WeakMap();
    transport = {
      prepare(body) {
        const adapter = nativeModels.includes(body.model) ? native
          : ordinary.get(body.model);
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
  let expectedDigests = Object.fromEntries(originals.map(file => [file.path, hash(file.content)]));
  let editPaths = config.files, workers = config.workers;
  let ledger;
  const persist = async () => {
    await writeFile(resolve(output, 'ledger.next'), JSON.stringify({version: 1, budget: config.budget,
      blocked: ledger.blocked, spentOrReservedMicros: config.budget.priorCostMicros + ledger.total(),
      attempts: ledger.attempts}, null, 2) + '\n', {mode: 0o600});
    await rename(resolve(output, 'ledger.next'), resolve(output, 'ledger.json'));
  };
  ledger = new SpendLedger(config.budget, persist);
  const pending = new Set();
  const verifyWithCount = (files, context, expectedTests) => {
    if (expectedTests === undefined) fail('invalid_scoped_verifier');
    const running = Promise.resolve().then(() => verifier.verify(files, {...context, root, expectedTests}));
    pending.add(running);
    running.finally(() => pending.delete(running)).catch(() => {});
    return running;
  };
  const verify = (files, context) => verifyWithCount(files, context, config.sequential
    ? config.sequential.stages.find(stage => stage.id === context.stage)?.expectedTests : config.expectedTests);
  try {
    await persist();
    await save('inputs.json', {version: 1, configSha256: hash(configBytes), catalogSha256: hash(catalogBytes),
      verifierSha256: verifierHash, sourceDigests: expectedDigests,
      ...(resume ? {resume: {...resume.provenance,
        ...(config.resumeContextFiles?.length ? {addedContextPaths: config.resumeContextFiles} : {})}} : {}),
      contextDigests: Object.fromEntries(contextFiles.map(file => [file.path, hash(file.content)])), pricingPins: pricing.pins});
    let discovery;
    if (config.discovery) {
      const settings = config.discovery;
      discovery = await runGatewaySourceDiscovery({transport, pricing, ledger, trialId: 'scoped-cli',
        model: settings.model, modelInput: settings.modelInput, files: originals, readOnlyPaths: settings.readOnlyPaths,
        maxTurns: settings.maxTurns, maxPromptBytes: settings.maxPromptBytes, maxCompletionTokens: settings.maxCompletionTokens,
        maxResultBytes: settings.maxResultBytes, maxSelectedBytes: settings.maxSelectedBytes, deadlineMs: settings.deadlineMs,
        reasoningEffort: settings.reasoningEffort, fitReadResults: true, includeCallBudget: true,
        fitTranscriptBudget: settings.fitTranscriptBudget ?? true, caseSensitiveSearch: settings.caseSensitiveSearch ?? true,
        splitSelectionWindows: settings.splitSelectionWindows ?? false, finalSelectionMenu: settings.finalSelectionMenu ?? false, signal: executionSignal});
      const handoff = createDiscoveryRepairPlan({selection: discovery.selection, files: originals,
        sourceRevision: settings.modelInput.baseCommit, readOnlyPaths: settings.readOnlyPaths,
        workerModel: settings.workerModel, reasoningEffort: config.options?.reasoningEffort ?? 'medium',
        maxSourceBytes: settings.maxSourceBytes, readOnlyContext: settings.readOnlyContext ?? 'selected-windows'});
      originals = handoff.originals;
      contextFiles = handoff.contextFiles;
      expectedDigests = handoff.expectedDigests;
      editPaths = handoff.task.editPaths;
      workers = handoff.workers.map(worker => ({...worker,
        ...(config.options?.reasoningEffort === null ? {reasoningEffort: null} : {})}));
      await save('discovery.json', {...discovery, binding: handoff.binding});
      if (config.goDependencyContext) {
        const augmentation = goDependencyContext({repositoryFiles, originals, files: originals, contextFiles});
        contextFiles = augmentation.contextFiles;
        workers = workers.map(worker => ({...worker,
          ...(worker.readOnlyPaths === undefined ? {} : {readOnlyPaths: [...new Set([
            ...worker.readOnlyPaths, ...augmentation.added.map(file => file.path),
          ])]})}));
        await save('go-discovery-context.json', goContextReceipt(augmentation));
      }
    }
    const failedOnlyMentor = config.mentor?.when === 'failed';
    let result;
    if (config.sequential) {
      const options = {...config.options};
      delete options.requireCompilerVerification;
      const sequenceOptions = {...options,
        transport, pricing, ledger, trialId: 'scoped-cli', task: {editPaths}, originals, contextFiles, expectedDigests,
        stages: config.sequential.stages.map(stage => ({...stage, instruction: config.instruction + '\n\n' + stage.instruction})),
        verify, signal: executionSignal};
      const outcome = config.sequential.fallback
        ? await runGatewaySequentialFallback({sequence: sequenceOptions, fallback: {...config.sequential.fallback,
          instruction: config.instruction, verify: (files, context) => verifyWithCount(files,
            {...context, stage: 'fallback', index: config.sequential.stages.length, final: true}, config.expectedTests)}})
        : await runGatewaySequentialRepair(sequenceOptions);
      const {publicPassed, artifact, ...sequence} = outcome;
      result = {...sequence, passed: publicPassed, files: publicPassed ? artifact : null, costBasis: 'gateway_client_estimate'};
    } else {
      result = await runGatewayScopedRepair({...(config.options ?? {}), transport, pricing, ledger, trialId: 'scoped-cli',
        task: {editPaths}, originals, contextFiles, expectedDigests, instruction: config.instruction,
        ...(resume ? {resumeInitialCandidate: resume.candidate} : {}),
        workers, fallbackModel: config.fallbackModel, workerRepairModel: config.workerRepairModel,
        workerRepairReasoningEffort: config.workerRepairReasoningEffort,
        expectedTests: config.expectedTests, verify, signal: executionSignal, initialOnly: failedOnlyMentor || config.options?.initialOnly === true});
    }
    const failedCandidate = result.failedCandidate;
    const beforeMentor = config.mentor ? {passed: result.passed,
      files: structuredClone(failedOnlyMentor && !result.passed ? failedCandidate?.files : result.files)} : null;
    if (failedOnlyMentor) {
      result = {...result};
      delete result.failedCandidate;
    }
    if (config.mentor && (failedOnlyMentor ? !result.passed && failedCandidate : result.passed)) {
      const settings = config.mentor, fullFile = (settings.editFormat ?? config.options?.editFormat) === 'full-file';
      const candidate = failedOnlyMentor ? failedCandidate.files : result.files;
      let reviewContextFiles = contextFiles;
      if (config.goDependencyContext) {
        const augmentation = goDependencyContext({repositoryFiles, originals, files: candidate, contextFiles,
          maxBytes: settings.maxContextBytes ?? 32768});
        reviewContextFiles = augmentation.contextFiles;
        await save('go-context.json', goContextReceipt(augmentation));
      }
      const reviewed = await runGatewayMentoredRepair({transport, pricing, ledger, trialId: 'scoped-cli',
        task: {editPaths}, originals, files: candidate, contextFiles: reviewContextFiles, initialCostMicros: result.costMicros,
        reviewFailedCandidate: failedOnlyMentor,
        instruction: config.instruction, models: {mentor: settings.model, worker: settings.workerModel},
        expectedTests: config.expectedTests, verify, signal: executionSignal, maxContextBytes: settings.maxContextBytes, contextMode: settings.contextMode,
        normalizeFindingIndentation: settings.normalizeFindingIndentation, relocateUniqueFindingQuotes: settings.relocateUniqueFindingQuotes, revisionContextLines: settings.revisionContextLines,
        maxRevisionContextBytes: settings.maxRevisionContextBytes,
        editFormat: settings.editFormat ?? config.options?.editFormat,
        preserveLineBoundaries: fullFile ? false : config.options?.preserveLineBoundaries,
        maxCompletionTokens: settings.maxCompletionTokens, maxMentorCompletionTokens: settings.maxMentorCompletionTokens,
        mentorReasoningEffort: settings.reasoningEffort,
        workerReasoningEffort: settings.workerReasoningEffort, maxRepairAttempts: settings.maxRepairAttempts,
        retainVerifiedOnCreditError: settings.retainVerifiedOnCreditError,
        deadlineMs: config.options?.deadlineMs, relocateUniqueSearch: fullFile ? false : config.options?.relocateUniqueSearch,
        completeLineIndentation: fullFile ? false : config.options?.completeLineIndentation});
      const {files, ...mentor} = reviewed;
      result = {...result, passed: reviewed.passed, files, costMicros: reviewed.costMicros, mentor};
    }
    if (failedOnlyMentor && !result.mentor) result = {...result,
      mentor: {reviewStatus: 'not-run', reason: result.passed ? 'initial-verification-passed' : 'no-admitted-candidate'}};
    if (config.mentor) {
      const calls = (result.mentor?.attempts ?? []).filter(attempt => attempt.metadata?.attempted === true);
      const before = Array.isArray(beforeMentor.files) ? new Map(beforeMentor.files.map(file => [file.path, file.content])) : null;
      const mentorSummary = {
        reviewCalls: calls.filter(attempt => attempt.phase === 'mentor-review').length,
        revisionCalls: calls.filter(attempt => ['worker-revision', 'worker-repair'].includes(attempt.phase)).length,
        beforePassed: beforeMentor.passed, afterPassed: result.passed,
        artifactChanged: before && Array.isArray(result.files)
          ? before.size !== result.files.length || result.files.some(file => before.get(file.path) !== file.content) : null,
      };
      result = {...result, mentor: {...result.mentor, summary: mentorSummary}};
    }
    if (discovery) result = {...result, costMicros: result.costMicros + discovery.costMicros,
      discoveryCostMicros: discovery.costMicros, discoveryActions: discovery.discovery.actions.length};
    await drainGatewayWorkers(ledger);
    await Promise.allSettled([...pending]);
    await persist();
    await save('result.json', {...result, sourceDigests: expectedDigests});
    return {passed: result.passed, costMicros: result.costMicros,
      spentOrReservedMicros: config.budget.priorCostMicros + ledger.total(), attempts: ledger.attempts.length,
      costBasis: result.costBasis,
      ...(resume ? {resumed: true} : {}),
      ...(config.options?.initialOnly ? {failedCandidateRetained: Boolean(result.failedCandidate)} : {}),
      ...(config.sequential ? {completedStages: (result.sequence ?? result).completedStages, stageCount: config.sequential.stages.length,
        ...(config.sequential.fallback ? {selected: result.selected, fallbackReason: result.fallbackReason} : {})} : {}),
      ...(result.mentor?.budgetBlocked ? {budgetBlocked: true, unknownCostMicros: result.mentor.unknownCostMicros} : {}),
      ...(config.mentor ? {reviewStatus: result.mentor?.reviewStatus ?? 'not-run', mentorSummary: result.mentor.summary} : {}),
      ...(discovery ? {discoveryCostMicros: discovery.costMicros, discoveredFiles: editPaths} : {})};
  } catch (error) {
    await drainGatewayWorkers(ledger);
    await Promise.allSettled([...pending]);
    await persist();
    const code = executionSignal?.aborted ? 'scoped_repair_aborted' : safeErrors.has(error?.message) ? error.message : 'scoped_repair_failed';
    if (error?.discovery) await save('discovery-failure.json', error.discovery);
    await save('failure.json', {error: code, blocked: ledger.blocked,
      ...(code === 'scoped_repair_failed' && error instanceof IncompleteGatewayVerificationError
        ? {reason: 'gateway_verification_incomplete'} : {}),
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
