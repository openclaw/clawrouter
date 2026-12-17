import { createHash } from 'node:crypto';
import { responseDisposition } from './fusion-native-provider.mjs';
import { compileGatewayMessagesSchema } from './fusion-gateway-messages-schema.mjs';
import { createGatewayMessagesPricing } from './fusion-gateway-messages-pricing.mjs';
import { errorCodes, failure, metadataFor, discardBody, abortable, readJson } from './fusion-gateway-http.mjs';
import { extractProviderErrorMetadata } from './fusion-gateway-error-metadata.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, names) => object(value) && Object.keys(value).every(key => names.includes(key));
const count = value => Number.isSafeInteger(value) && value >= 0;
const token = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,256}$/.test(value);
async function errorMetadata(response, limit, signal) {
  let body;
  try {
    body = await readJson(response, Math.min(limit, 16384), AbortSignal.any([signal, AbortSignal.timeout(250)]));
  } catch { return {}; }
  return extractProviderErrorMetadata(body);
}

function nativeBody(input, models) {
  let body;
  try { body = structuredClone(input); } catch { throw new Error('invalid_gateway_request'); }
  if (!keys(body, ['model', 'messages', 'max_completion_tokens', 'reasoning_effort', 'response_format'])
    || !models.has(body.model) || !count(body.max_completion_tokens) || !body.max_completion_tokens
    || !Array.isArray(body.messages) || !body.messages.length || body.messages.some(message => !keys(message, ['role', 'content'])
      || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string')
    || body.reasoning_effort !== undefined && !['low', 'medium', 'high'].includes(body.reasoning_effort)) throw new Error('invalid_gateway_request');
  const system = [], messages = [];
  for (const message of body.messages) {
    if (message.role === 'system') {
      if (messages.length) throw new Error('invalid_gateway_request');
      system.push({ type: 'text', text: message.content });
    } else messages.push(message);
  }
  if (!messages.length || messages[0].role !== 'user' || messages.at(-1).role !== 'user') throw new Error('invalid_gateway_request');
  const output = {};
  let schema;
  if (body.reasoning_effort !== undefined) output.effort = body.reasoning_effort;
  const format = body.response_format;
  if (format !== undefined) {
    if (!keys(format, ['type', 'json_schema']) || !['text', 'json_schema'].includes(format.type)) throw new Error('invalid_gateway_request');
    if (format.type === 'text') {
      if (format.json_schema !== undefined) throw new Error('invalid_gateway_request');
    } else {
      if (!keys(format.json_schema, ['name', 'strict', 'schema']) || !object(format.json_schema.schema)
        || !token(format.json_schema.name) || format.json_schema.strict !== true) throw new Error('invalid_gateway_request');
      schema = compileGatewayMessagesSchema(format.json_schema.schema);
      output.format = { type: 'json_schema', schema: schema.wire };
    }
  }
  return { requestedModel: body.model, schema, payload: { model: models.get(body.model), max_tokens: body.max_completion_tokens, stream: false,
    service_tier: 'standard_only', speed: 'standard', inference_geo: 'global',
    ...(system.length ? { system } : {}), messages, ...(Object.keys(output).length ? { output_config: output } : {}) } };
}

function nativeReceipt(result, model, metadata, schema) {
  if (!object(result) || result.type !== 'message' || result.role !== 'assistant' || !token(result.model)
    || !Array.isArray(result.content) || !object(result.usage) || !count(result.usage.input_tokens)
    || !count(result.usage.output_tokens)) throw new Error('gateway_invalid_response');
  let text = '', blocked = false;
  for (const block of result.content) {
    if (!object(block)) throw new Error('gateway_invalid_response');
    if (block.type === 'text' && typeof block.text === 'string') text += block.text;
    else if (block.type === 'thinking' && typeof block.thinking === 'string' || block.type === 'redacted_thinking' && typeof block.data === 'string') continue;
    else blocked = true;
  }
  const classified = responseDisposition({ choices: [{ message: { content: text }, finish_reason: result.stop_reason }] });
  let disposition = blocked && classified === 'complete' ? 'unknown_content' : classified;
  if (disposition === 'complete' && schema) {
    try { if (!schema.accepts(JSON.parse(text))) disposition = 'invalid_schema'; }
    catch { disposition = 'invalid_schema'; }
  }
  return { model, reportedModel: result.model, serviceTier: result.usage.service_tier ?? null,
    usage: structuredClone(result.usage), disposition, content: disposition === 'complete' ? text : null,
    metadata: Object.freeze(metadata) };
}

export function createGatewayMessagesTransport({ baseUrl, apiKey, catalog, models, fetcher = fetch,
  timeoutMs = 120000, maxRequestBytes = 1048576, maxResponseBytes = 2097152 }) {
  const pricing = createGatewayMessagesPricing({ catalog, models });
  const selected = new Map(pricing.pins.map(pin => [pin.model, pin.upstream]));
  let url;
  try { url = new URL(baseUrl); } catch { throw new Error('invalid_gateway_url'); }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    || url.username || url.password || url.search || url.hash || !['/', '/v1', '/v1/'].includes(url.pathname)) throw new Error('invalid_gateway_url');
  url.pathname = '/v1/native/anthropic/v1/messages';
  if (typeof apiKey !== 'string' || !apiKey.trim() || apiKey.length > 8192 || /[\r\n]/.test(apiKey)) throw new Error('invalid_gateway_key');
  if (typeof fetcher !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000
    || [maxRequestBytes, maxResponseBytes].some(n => !Number.isSafeInteger(n) || n < 1 || n > 16777216)) throw new Error('invalid_gateway_limits');
  const prepared = new WeakMap();
  const prepare = input => {
    const { requestedModel, schema, payload: body } = nativeBody(input, selected);
    let serialized;
    try { serialized = JSON.stringify(body); } catch { throw new Error('invalid_gateway_request'); }
    const requestBytes = Buffer.byteLength(serialized);
    if (requestBytes > maxRequestBytes) throw new Error('gateway_request_limit');
    const handle = Object.freeze({ model: requestedModel, maxCompletionTokens: body.max_tokens, requestBytes,
      requestFormat: 'anthropic.messages', requestMode: 'standard-global',
      requestSha256: createHash('sha256').update(serialized).digest('hex') });
    pricing.quote(handle);
    prepared.set(handle, { serialized, schema });
    return handle;
  };
  const send = async (handle, { signal } = {}) => {
    const entry = prepared.get(handle);
    if (entry === undefined) throw new Error('invalid_gateway_prepared_call');
    const { serialized, schema } = entry;
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw new Error('invalid_gateway_signal');
    prepared.delete(handle);
    const deadline = new AbortController(), timer = setTimeout(() => deadline.abort(), timeoutMs);
    const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
    let attempted = false, metadata = {};
    try {
      combined.throwIfAborted();
      const response = await abortable(() => {
        combined.throwIfAborted(); attempted = true;
        return Promise.resolve(fetcher(url.href, { method: 'POST', redirect: 'error', signal: combined,
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', 'anthropic-version': '2023-06-01' }, body: serialized }))
          .then(response => { if (combined.aborted) discardBody(response); return response; });
      }, combined);
      metadata = metadataFor(response);
      if (!response.ok) {
        metadata = {...metadata, ...await errorMetadata(response, maxResponseBytes, combined)};
        throw new Error('gateway_http_error');
      }
      return nativeReceipt(await readJson(response, maxResponseBytes, combined), handle.model, metadata, schema);
    } catch (error) {
      const code = combined.aborted ? (signal?.aborted ? 'gateway_aborted' : 'gateway_timeout')
        : errorCodes.has(error?.message) ? error.message : 'gateway_transport_failed';
      throw failure(code, attempted, metadata);
    } finally { clearTimeout(timer); }
  };
  return Object.freeze({ prepare, send });
}
