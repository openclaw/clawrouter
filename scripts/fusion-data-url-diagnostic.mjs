import assert from 'node:assert/strict';
import { MIMEType } from 'node:util';

// Observe a fixed one-byte fixture through Fetch, without network requests.
// This is a consumer diagnostic, not a complete vCard correctness verdict.
export async function observeDataUrlHeader(header) {
  assert.equal(typeof header, 'string');
  assert.ok(header.length > 0 && header.length <= 4096 && !/[\r\n]/.test(header), 'invalid_header');
  const url = new URL(`data:${header};base64,AA==`);
  const fragment = url.hash;
  let response;
  try { response = await fetch(url); }
  catch { return { loaded: false, fragment }; }
  const contentType = response.headers.get('content-type');
  const mime = new MIMEType(contentType);
  return {
    loaded: true,
    fragment,
    contentType,
    essence: mime.essence,
    parameters: [...mime.params].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
    bytes: [...new Uint8Array(await response.arrayBuffer())],
  };
}

export async function compareDataUrlHeaders(actual, expected) {
  const [left, right] = await Promise.all([observeDataUrlHeader(actual), observeDataUrlHeader(expected)]);
  const loaded = left.loaded && right.loaded;
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return {
    actual: left,
    expected: right,
    payloadEqual: loaded && equal(left.bytes, right.bytes),
    mimeEqual: loaded && left.essence === right.essence && equal(left.parameters, right.parameters),
    fragmentFree: left.fragment === '' && right.fragment === '',
  };
}
