import {readJson} from './fusion-gateway-http.mjs';

const types = new Set(['invalid_request_error', 'authentication_error', 'permission_error',
  'not_found_error', 'request_too_large', 'rate_limit_error', 'api_error', 'overloaded_error']);
const hints = new Set(['insufficient-credit', 'invalid-structured-output']);
const fields = ['response_format.json_schema', 'response_format', 'reasoning_effort', 'max_completion_tokens', 'output_config.format.schema', 'output_config.format', 'output_config.effort',
  'output_config', 'inference_geo', 'service_tier', 'max_tokens', 'messages', 'system', 'stream', 'speed', 'model'];

function requestField(value) {
  if (typeof value !== 'string' || value.length > 128 || !/^[A-Za-z0-9_.[\]]+$/.test(value)) return undefined;
  const path = value.startsWith('body.') ? value.slice(5) : value;
  return fields.find(field => path === field || path.startsWith(field + '.') || path.startsWith(field + '['));
}

/** A finite projection, safe to copy from an untrusted adapter into an attempt. */
export function safeProviderErrorMetadata(value) {
  try {
    const {providerErrorType, providerErrorField, providerErrorFieldSource, providerErrorHint} = value ?? {};
    const result = {};
    if (types.has(providerErrorType)) result.providerErrorType = providerErrorType;
    if (fields.includes(providerErrorField) && ['param', 'message-prefix'].includes(providerErrorFieldSource)) {
      result.providerErrorField = providerErrorField;
      result.providerErrorFieldSource = providerErrorFieldSource;
    }
    if (hints.has(providerErrorHint)) result.providerErrorHint = providerErrorHint;
    return result;
  } catch { return {}; }
}

/** Extract categories only; never return provider prose or arbitrary identifiers. */
export function extractProviderErrorMetadata(body) {
  const error = body?.error;
  if (!error || typeof error !== 'object' || Array.isArray(error)) return {};
  const metadata = {providerErrorType: error.type};
  if (error.code === 'json_validate_failed') metadata.providerErrorHint = 'invalid-structured-output';
  let field = requestField(error.param), source = 'param';
  if (typeof error.message === 'string') {
    if (!field) {
      const prefix = /^([A-Za-z0-9_.[\]]{1,128})\s*:/.exec(error.message)
        ?? /^(?:Unknown|Unsupported|Invalid|Unexpected) (?:parameter|field):?\s+['"]?([A-Za-z0-9_.[\]]{1,128})/i.exec(error.message);
      field = requestField(prefix?.[1]); source = 'message-prefix';
    }
    if (!metadata.providerErrorHint && /\b(?:credit balance is too low|insufficient credits?|insufficient (?:credit )?balance)\b/i.test(error.message)) {
      metadata.providerErrorHint = 'insufficient-credit';
    }
  }
  if (field) { metadata.providerErrorField = field; metadata.providerErrorFieldSource = source; }
  return safeProviderErrorMetadata(metadata);
}

/** Read a small error envelope without exposing provider prose or delaying failure. */
export async function readProviderErrorMetadata(response, limit, signal) {
  let body;
  try {
    body = await readJson(response, Math.min(limit, 16384), AbortSignal.any([signal, AbortSignal.timeout(250)]));
  } catch { return {}; }
  return extractProviderErrorMetadata(body);
}
