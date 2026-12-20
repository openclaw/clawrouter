import { createHash } from 'node:crypto';
import { responseDisposition } from './fusion-native-provider.mjs';
import { readProviderErrorMetadata } from './fusion-gateway-error-metadata.mjs';
import { errorCodes, failure, metadataFor, discardBody, abortable, readJson } from './fusion-gateway-http.mjs';

const count = value => Number.isSafeInteger(value) && value >= 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const token = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,256}$/.test(value);
function validateUsage(usage) {
  if (!object(usage) || !count(usage.prompt_tokens) || !count(usage.completion_tokens)
    || !count(usage.total_tokens) || usage.total_tokens !== usage.prompt_tokens + usage.completion_tokens) {
    throw new Error('gateway_invalid_usage');
  }
  for (const key of ['prompt_tokens_details', 'completion_tokens_details']) {
    if (usage[key] !== undefined && (!object(usage[key])
      || Object.entries(usage[key]).some(([name, value]) => {
        if (key !== 'prompt_tokens_details' || name !== 'cache_write_tokens_details') return !count(value);
        if (!object(value) || Object.keys(value).some(ttl => !['ttl_12h_tokens', 'ttl_30m_tokens'].includes(ttl))
          || Object.values(value).some(tokens => !count(tokens))) return true;
        return (value.ttl_12h_tokens ?? 0) + (value.ttl_30m_tokens ?? 0) !== usage[key].cache_write_tokens;
      }))) throw new Error('gateway_invalid_usage');
  }
  const input = usage.prompt_tokens_details ?? {}, output = usage.completion_tokens_details ?? {};
  if ((input.cached_tokens ?? 0) + (input.cache_write_tokens ?? 0) > usage.prompt_tokens
    || (output.reasoning_tokens ?? 0) > usage.completion_tokens) throw new Error('gateway_invalid_usage');
  // Preserve all usage fields for caller-side tariff qualification. Validation
  // of counts does not imply that every modality or provider tariff is priced.
  return structuredClone(usage);
}

/** Text-only, non-streaming transport. prepare() performs no network I/O so a
 * caller can reserve an entire worker group before send() dispatches any call. */
export function createGatewayTransport({ baseUrl, apiKey, fetcher = fetch,
  timeoutMs = 120000, maxRequestBytes = 1048576, maxResponseBytes = 2097152,
  outputTokenField = 'max_completion_tokens' }) {
  let url;
  try { url = new URL(baseUrl); } catch { throw new Error('invalid_gateway_url'); }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:'
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    || url.username || url.password || url.search || url.hash || !['/', '/v1', '/v1/'].includes(url.pathname)) {
    throw new Error('invalid_gateway_url');
  }
  url.pathname = '/v1/chat/completions';
  if (typeof apiKey !== 'string' || !apiKey.trim() || apiKey.length > 8192 || /[\r\n]/.test(apiKey)) {
    throw new Error('invalid_gateway_key');
  }
  if (typeof fetcher !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000
    || [maxRequestBytes, maxResponseBytes].some(n => !Number.isSafeInteger(n) || n < 1 || n > 16777216)
    || !['max_completion_tokens', 'max_tokens'].includes(outputTokenField)) {
    throw new Error('invalid_gateway_limits');
  }
  const prepared = new WeakMap();
  const prepare = input => {
    let body;
    try { body = structuredClone(input); } catch { throw new Error('invalid_gateway_request'); }
    const keys = ['model', 'messages', 'max_completion_tokens', 'reasoning_effort', 'response_format'];
    if (!object(body) || Object.keys(body).some(key => !keys.includes(key))
      || !token(body.model) || !body.model.includes('/') || body.model.startsWith('clawrouter/')
      || !Number.isSafeInteger(body.max_completion_tokens) || body.max_completion_tokens < 1
      || !Array.isArray(body.messages) || !body.messages.length || body.messages.some(message => !object(message)
        || Object.keys(message).some(key => !['role', 'content'].includes(key))
        || !['system', 'developer', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string')
      || body.reasoning_effort !== undefined && !['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(body.reasoning_effort)
      || body.response_format !== undefined && (!object(body.response_format)
        || !['text', 'json_object', 'json_schema'].includes(body.response_format.type))) throw new Error('invalid_gateway_request');
    if (body.response_format?.type === 'json_object'
      && (body.model.startsWith('openai/') || body.model.startsWith('deepseek/'))
      && !body.messages.some(message => /json/i.test(message.content))) {
      throw new Error('gateway_json_object_instruction_missing');
    }
    const wire = { ...body, stream: false };
    if (outputTokenField === 'max_tokens') {
      wire.max_tokens = wire.max_completion_tokens;
      delete wire.max_completion_tokens;
    }
    let serialized;
    try { serialized = JSON.stringify(wire); }
    catch { throw new Error('invalid_gateway_request'); }
    const requestBytes = Buffer.byteLength(serialized);
    if (requestBytes > maxRequestBytes) throw new Error('gateway_request_limit');
    const handle = Object.freeze({ model: body.model, outputTokenField, maxCompletionTokens: body.max_completion_tokens,
      ...(body.reasoning_effort === undefined ? {} : { reasoningEffort: body.reasoning_effort }),
      requestBytes, requestSha256: createHash('sha256').update(serialized).digest('hex') });
    prepared.set(handle, serialized);
    return handle;
  };
  const send = async (handle, { signal } = {}) => {
    const serialized = prepared.get(handle);
    if (serialized === undefined) throw new Error('invalid_gateway_prepared_call');
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw new Error('invalid_gateway_signal');
    // A prepared request is single-use. Retrying needs a new reservation.
    prepared.delete(handle);
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), timeoutMs);
    const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
    let attempted = false, metadata = {};
    try {
      combined.throwIfAborted();
      const response = await abortable(() => {
        combined.throwIfAborted();
        attempted = true;
        return Promise.resolve(fetcher(url.href, {
          method: 'POST', redirect: 'error', signal: combined,
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: serialized,
        })).then(response => {
          // Custom transports may resolve even after ignoring cancellation.
          if (combined.aborted) discardBody(response);
          return response;
        });
      }, combined);
      metadata = metadataFor(response);
      if (!response.ok) {
        metadata = {...metadata, ...await readProviderErrorMetadata(response, maxResponseBytes, combined)};
        throw new Error('gateway_http_error');
      }
      const result = await readJson(response, maxResponseBytes, combined);
      const usage = validateUsage(result?.usage);
      const nestedTier = handle.model.startsWith('mistral/') ? usage.service_tier : undefined;
      if (!object(result) || !token(result.model) || !Array.isArray(result.choices) || result.choices.length !== 1
        || !object(result.choices[0]?.message) || result.choices[0].message.role !== 'assistant'
        || result.service_tier != null && !token(result.service_tier)
        || nestedTier != null && (!token(nestedTier) || result.service_tier != null && result.service_tier !== nestedTier)) {
        throw new Error('gateway_invalid_response');
      }
      const message = result.choices[0].message;
      const disposition = message.tool_calls || message.function_call ? 'paused' : responseDisposition(result);
      if (disposition === 'truncated') {
        const reasoningTokens = usage.completion_tokens_details?.reasoning_tokens;
        metadata.truncation = { maxCompletionTokens: handle.maxCompletionTokens, completionTokens: usage.completion_tokens,
          ...(reasoningTokens !== undefined ? { reasoningTokens } : {}) };
      }
      return { model: handle.model, reportedModel: result.model, serviceTier: result.service_tier ?? nestedTier ?? null, usage,
        disposition, content: disposition === 'complete' ? result.choices[0].message.content : null,
        metadata: Object.freeze(metadata) };
    } catch (error) {
      const code = combined.aborted ? (signal?.aborted ? 'gateway_aborted' : 'gateway_timeout')
        : errorCodes.has(error?.message) ? error.message : 'gateway_transport_failed';
      // Do not retain provider error bodies, network exception causes or URLs.
      throw failure(code, attempted, metadata);
    } finally { clearTimeout(timer); }
  };
  return Object.freeze({ prepare, send });
}
