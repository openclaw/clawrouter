const token = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,256}$/.test(value);
export const errorCodes = new Set(['gateway_http_error', 'gateway_response_limit', 'gateway_invalid_json',
  'gateway_invalid_response', 'gateway_invalid_usage', 'gateway_aborted', 'gateway_timeout']);

export function failure(code, attempted, metadata) {
  const error = new Error(code);
  error.attempted = attempted;
  error.metadata = Object.freeze({ ...metadata });
  return error;
}

export function metadataFor(response) {
  const metadata = { httpStatus: response.status };
  for (const [header, field] of [['x-clawrouter-request-id', 'routerRequestId'],
    ['x-clawrouter-upstream-provider', 'provider']]) {
    const value = response.headers.get(header);
    if (token(value)) metadata[field] = value;
  }
  return metadata;
}

export function discardBody(response) {
  try { void response?.body?.cancel().catch(() => {}); } catch { /* Best-effort cleanup. */ }
}

export async function abortable(start, signal) {
  signal.throwIfAborted();
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try { return await Promise.race([Promise.resolve().then(start), aborted]); }
  finally { signal.removeEventListener('abort', onAbort); }
}

export async function readJson(response, limit, signal) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('gateway_invalid_json');
  let complete = false;
  try {
    const length = response.headers.get('content-length');
    if (length && /^\d+$/.test(length) && Number(length) > limit) throw new Error('gateway_response_limit');
    const chunks = [];
    let bytes = 0;
    for (;;) {
      const { value, done } = await abortable(() => reader.read(), signal);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error('gateway_response_limit');
      chunks.push(value);
    }
    complete = true;
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { throw new Error('gateway_invalid_json'); }
  } finally {
    // Cancellation must not turn a bounded read into an unbounded cleanup wait.
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

