import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// This contract is for verbatim {{name}} slots, not general template evaluation.
export function literalPlaceholderNames(text) {
  const slots = [];
  const rest = text.replace(/(?<![\\$])\{\{([A-Za-z_][A-Za-z_0-9]*)\}\}/g, (_, name) => {
    slots.push(name);
    return '';
  });
  return /[{}]/.test(rest) ? null : slots.sort();
}

function matches(expected, translation) {
  if (typeof translation !== 'string' || !translation.trim()) return false;
  const actual = literalPlaceholderNames(translation);
  return actual !== null && actual.length === expected.length
    && actual.every((name, index) => name === expected[index]);
}

export function preservesNamedPlaceholders(source, translation) {
  if (typeof source !== 'string') throw new TypeError('expected source text');
  const expected = literalPlaceholderNames(source);
  return expected?.length ? matches(expected, translation) : null;
}

// Fetch at most one alternative. The provider callback owns errors and cancellation.
export async function selectPlaceholderTranslation(source, first, fetchPeer) {
  if (typeof first !== 'string' || !first.trim()) throw new TypeError('expected first translation');
  if (typeof fetchPeer !== 'function') throw new TypeError('expected peer callback');
  const verdict = preservesNamedPlaceholders(source, first);
  if (verdict !== false) return { text: first, selected: 'first', peerRequested: false };
  const peer = await fetchPeer();
  return preservesNamedPlaceholders(source, peer)
    ? { text: peer, selected: 'peer', peerRequested: true }
    : { text: first, selected: 'first', peerRequested: true };
}

async function main(args) {
  if (args.length !== 2 || args[0] !== 'select') {
    throw new Error('usage: node scripts/fusion-placeholder-fallback.mjs select <input.json|->');
  }
  const input = args[1] === '-' ? process.stdin : await readFile(args[1], 'utf8');
  let serialized = '';
  if (typeof input === 'string') serialized = input;
  else {
    input.setEncoding('utf8');
    for await (const chunk of input) serialized += chunk;
  }
  const row = JSON.parse(serialized);
  const picked = await selectPlaceholderTranslation(row.source, row.first, () => row.peer);
  process.stdout.write(JSON.stringify(picked) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof SyntaxError ? 'invalid input JSON' : error.message);
    process.exitCode = 1;
  });
}
