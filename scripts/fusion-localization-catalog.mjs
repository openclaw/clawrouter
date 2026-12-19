import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { literalPlaceholderNames } from './fusion-placeholder-fallback.mjs';

// Native JSON parsing validates escapes. Check the flat token grammar as well:
// JSON.parse alone silently keeps the last occurrence of a duplicate decoded key.
function parseMap(text) {
  if (typeof text !== 'string') return null;
  let body = text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/gu, '');
  if (body.startsWith('```')) {
    const fence = /^```json[ \t]*\r?\n([\s\S]*)\r?\n```$/u.exec(body);
    if (!fence) return null;
    body = fence[1];
  }
  let obj;
  try {
    obj = JSON.parse(body);
  } catch {
    return null;
  }
  let strings = 0;
  const shape = body.replace(/"(?:\\[\s\S]|[^"\\])*"/gu, () => {
    strings++;
    return 's';
  }).replace(/[ \t\r\n]/gu, '');
  if (!/^\{(?:s:s(?:,s:s)*)?\}$/u.test(shape)) return null;
  const fields = new Map(Object.entries(obj));
  return fields.size * 2 === strings ? fields : null;
}

function trustedSchema(source) {
  const parsed = parseMap(source);
  if (!parsed?.size) return null;
  const schema = new Map();
  for (const [key, value] of parsed) {
    const names = literalPlaceholderNames(value);
    if (!value.trim() || names === null) return null;
    schema.set(key, names);
  }
  return schema;
}

function usable(schema, parsed) {
  const out = new Map();
  if (!parsed) return out;
  for (const [key, required] of schema) {
    const value = parsed.get(key);
    if (!value?.trim()) continue;
    const names = literalPlaceholderNames(value);
    if (names && names.length === required.length && names.every((name, i) => name === required[i])) {
      out.set(key, value);
    }
  }
  return out;
}

function completeOriginal(schema, parsed, valid) {
  return parsed && valid.size === schema.size && parsed.size === schema.size;
}

export async function selectLocalizationCatalog(source, first, fetchPeer) {
  if (typeof source !== 'string' || typeof first !== 'string') throw new TypeError('expected source and first catalog');
  if (typeof fetchPeer !== 'function') throw new TypeError('expected peer callback');
  const schema = trustedSchema(source);
  const result = (text, status, valid, peerRequested, firstUsable, peerUsed) =>
    ({ text, status, valid, peerRequested, firstUsable, peerUsed });
  if (!schema) return result(first, 'unsupported', null, false, 0, 0);
  const parsed = parseMap(first);
  const fromFirst = usable(schema, parsed);
  if (completeOriginal(schema, parsed, fromFirst)) return result(first, 'first', true, false, fromFirst.size, 0);

  const missing = [...schema.keys()].filter(key => !fromFirst.has(key));
  let fromPeer = new Map();
  if (missing.length) {
    const peer = await fetchPeer([...missing]);
    const parsedPeer = parseMap(peer);
    fromPeer = usable(schema, parsedPeer);
    if (missing.some(key => !fromPeer.has(key))) return result(first, 'unresolved', false, true, fromFirst.size, 0);
    if (!fromFirst.size && completeOriginal(schema, parsedPeer, fromPeer)) {
      return result(peer, 'peer', true, true, 0, schema.size);
    }
  }
  const combined = Object.create(null);
  for (const key of schema.keys()) combined[key] = fromFirst.get(key) ?? fromPeer.get(key);
  return result(JSON.stringify(combined), 'reconstructed', true, !!missing.length, fromFirst.size, missing.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file, ...extra] = process.argv.slice(2);
    if (!file || extra.length) {
      throw new Error('usage: node scripts/fusion-localization-catalog.mjs <input.json>');
    }
    const { source, first, peer } = JSON.parse(await readFile(file, 'utf8'));
    const result = await selectLocalizationCatalog(source, first, () => peer);
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'invalid input JSON' : error.message);
    process.exitCode = 1;
  }
}
