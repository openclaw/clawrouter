import {constants} from 'node:fs';
import {open, lstat, link, unlink, realpath} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash, randomUUID} from 'node:crypto';
import {auditGatewayComparison} from './fusion-comparison-audit.mjs';
import {createGatewayCatalogPricing} from './fusion-gateway-pricing.mjs';
import {createGatewayMessagesPricing} from './fusion-gateway-messages-pricing.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = code => { throw new Error(code); };
const keys = ['version', 'catalogSha256', 'pricingFormats', 'protocol', 'rows', 'ledger', 'calls', 'verifications'];
const formats = new Map([['openai.chat_completions', createGatewayCatalogPricing], ['anthropic.messages', createGatewayMessagesPricing]]);
const safeError = error => /^(?:(?:invalid|incomplete|missing|unsettled)_comparison_[a-z_]+|comparison_[a-z_]+)$/.test(error?.message ?? '')
  ? error.message : 'comparison_cli_failed';

async function readBounded(path, limit) {
  let handle;
  try {
    const before = await lstat(path);
    if (!before.isFile() || before.isSymbolicLink()) fail('comparison_cli_input_unavailable');
    if (before.size > limit) fail('comparison_cli_input_too_large');
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const info = await handle.stat();
    if (!info.isFile() || info.ino !== before.ino || info.dev !== before.dev || info.size !== before.size) {
      fail('comparison_cli_input_changed');
    }
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const result = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!result.bytesRead) fail('comparison_cli_input_changed');
      offset += result.bytesRead;
    }
    if ((await handle.read(Buffer.alloc(1), 0, 1, offset)).bytesRead) fail('comparison_cli_input_changed');
    const after = await handle.stat();
    if (after.size !== info.size || after.mtimeMs !== info.mtimeMs) fail('comparison_cli_input_changed');
    return bytes;
  } catch (error) {
    if (safeError(error) !== 'comparison_cli_failed') throw error;
    fail('comparison_cli_input_unavailable');
  } finally { await handle?.close(); }
}

function decode(bytes) {
  try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)); }
  catch { fail('comparison_cli_invalid_json'); }
}

function createPrice(input, catalog) {
  const mapping = input.pricingFormats;
  if (!object(mapping) || !Array.isArray(input.calls) || input.calls.some(call => !object(call) || typeof call.model !== 'string')
    || catalog?.version !== 'clawrouter.client-catalog.v1' || catalog.scope?.authType !== 'proxy_key'
    || !Number.isFinite(Date.parse(catalog.observedAt)) || !Array.isArray(catalog.providers)) {
    fail('comparison_cli_pricing_unqualified');
  }
  const models = [...new Set(input.calls.map(call => call.model))].sort();
  if (models.length > 8 || JSON.stringify(models) !== JSON.stringify(Object.keys(mapping).sort())
    || Object.values(mapping).some(format => !formats.has(format))) fail('comparison_cli_pricing_unqualified');
  const byModel = new Map(), pins = [];
  try {
    for (const [format, create] of formats) {
      const selected = models.filter(model => mapping[model] === format);
      if (!selected.length) continue;
      const pricing = create({catalog, models: selected});
      pins.push(...pricing.pins);
      for (const model of selected) byModel.set(model, pricing);
    }
  } catch { fail('comparison_cli_pricing_unqualified'); }
  return {pins, price(call) {
    const pricing = byModel.get(call.model), format = mapping[call.model];
    const receipt = {model: call.model, reportedModel: call.reportedModel, serviceTier: call.serviceTier,
      metadata: {provider: call.provider}, usage: call.usage};
    const costMicros = pricing.estimate(receipt);
    const normalized = structuredClone(receipt), usage = normalized.usage;
    if (format === 'openai.chat_completions') {
      usage.prompt_tokens_details = {...usage.prompt_tokens_details, cached_tokens: 0, cache_write_tokens: 0};
      if (usage.prompt_tokens_details.cache_write_tokens_details) {
        for (const key of Object.keys(usage.prompt_tokens_details.cache_write_tokens_details)) {
          usage.prompt_tokens_details.cache_write_tokens_details[key] = 0;
        }
      }
    } else {
      usage.input_tokens += (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
      if (!Number.isSafeInteger(usage.input_tokens)) fail('comparison_cli_pricing_unqualified');
      usage.cache_read_input_tokens = 0; usage.cache_creation_input_tokens = 0;
      usage.cache_creation = {ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0};
    }
    return {costMicros, normalizedMicros: pricing.estimate(normalized)};
  }};
}

async function publish(path, report) {
  let temporary, created = false;
  try {
    const parent = await realpath(dirname(resolve(path))), name = basename(path);
    temporary = join(parent, `.${name}.${randomUUID()}.next`);
    const handle = await open(temporary, 'wx', 0o600);
    created = true;
    try { await handle.writeFile(JSON.stringify(report, null, 2) + '\n'); }
    finally { await handle.close(); }
    await link(temporary, join(parent, name));
  } catch (error) {
    fail(error?.code === 'EEXIST' ? 'comparison_cli_output_exists' : 'comparison_cli_publish_failed');
  } finally {
    if (created) await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') fail('comparison_cli_cleanup_failed'); });
  }
}

export async function auditComparisonFromFiles({inputPath, catalogPath, outputPath}) {
  if (![inputPath, catalogPath, outputPath].every(path => typeof path === 'string' && path.length > 0)) {
    fail('comparison_cli_invalid_arguments');
  }
  const inputBytes = await readBounded(inputPath, 16 * 1024 * 1024), catalogBytes = await readBounded(catalogPath, 8 * 1024 * 1024);
  const input = decode(inputBytes), catalog = decode(catalogBytes);
  if (!object(input) || input.version !== 1 || Object.keys(input).length !== keys.length
    || Object.keys(input).some(key => !keys.includes(key))) fail('comparison_cli_invalid_input');
  if (input.catalogSha256 !== hash(catalogBytes)) fail('comparison_cli_catalog_mismatch');
  const {pins, price} = createPrice(input, catalog);
  const comparison = auditGatewayComparison({...input, price});
  const report = {version: 'fusion.gateway-comparison-file.v1', inputSha256: hash(inputBytes),
    catalogSha256: hash(catalogBytes), pricingPinsSha256: hash(JSON.stringify(pins)),
    costBasis: 'gateway_client_estimate', comparison};
  await publish(outputPath, report);
  return report;
}

export function comparisonAuditArguments(args) {
  const names = {'--input': 'inputPath', '--catalog': 'catalogPath', '--out': 'outputPath'}, parsed = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = names[args[index]], value = args[index + 1];
    if (!name || parsed[name] !== undefined || !value || value.startsWith('--')) fail('comparison_cli_invalid_arguments');
    parsed[name] = value;
  }
  if (Object.keys(parsed).length !== 3) fail('comparison_cli_invalid_arguments');
  return parsed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length === 3 && process.argv[2] === '--help') {
      console.log('node scripts/fusion-comparison-audit-cli.mjs --input bundle.json --catalog catalog.json --out summary.json');
    } else {
      const report = await auditComparisonFromFiles(comparisonAuditArguments(process.argv.slice(2)));
      console.log(JSON.stringify(report));
      process.exitCode = report.comparison.smokeGatePassed ? 0 : 1;
    }
  } catch (error) {
    console.error(JSON.stringify({error: safeError(error)})); process.exitCode = 2;
  }
}
