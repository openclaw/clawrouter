import { readFile } from 'node:fs/promises';
import { runExactVote } from './fusion-exact-vote.mjs';

const usage = [
  'node scripts/fusion-choice-cascade.mjs plan <pairs.jsonl> [--tie-break first|third]',
  'node scripts/fusion-choice-cascade.mjs apply <pairs.jsonl> <thirds.jsonl> [--tie-break first|third]',
].join('\n');
const callOrder = ['first', 'second', 'third'];

async function readRows(path) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path));
  const rows = new Map();
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new Error(`invalid JSON on line ${index + 1} of ${path}`);
    }
    if (typeof row?.id !== 'string' || !row.id.trim() || rows.has(row.id)) {
      throw new Error(`invalid or duplicate id on line ${index + 1} of ${path}`);
    }
    rows.set(row.id, row);
  }
  return rows;
}

function letter(value, count, id) {
  if (value === null) return null;
  if (typeof value !== 'string') throw new Error(`expected a string or null answer for ${id}`);
  const trimmed = value.trim();
  if (!/^[a-j]$/i.test(trimmed)) return null;
  const upper = trimmed.toUpperCase();
  return upper.charCodeAt(0) - 65 < count ? upper : null;
}

async function main(args) {
  const [mode, pairsPath, thirdsPath] = args;
  if (mode === '--help' && args.length === 1) return usage + '\n';
  if (mode !== 'plan' && mode !== 'apply') throw new Error(usage);
  const required = mode === 'plan' ? 2 : 3;
  const options = args.slice(required);
  if (args.length < required || (options.length && !(options.length === 2
    && options[0] === '--tie-break' && ['first', 'third'].includes(options[1])))) {
    throw new Error(usage);
  }
  const tieOrder = options[1] === 'third' ? ['third', 'first', 'second'] : callOrder;
  const workers = callOrder.map(id => ({ id, weight: 1, priority: tieOrder.indexOf(id) }));
  const pairs = await readRows(pairsPath);
  const thirds = mode === 'apply' ? await readRows(thirdsPath) : null;
  const needed = [];
  const results = [];
  for (const { id, option_count: count, first, second } of pairs.values()) {
    if (!Number.isInteger(count) || count < 2 || count > 10) {
      throw new Error(`option_count must be an integer from 2 to 10 for ${id}`);
    }
    const answers = { first: letter(first, count, id), second: letter(second, count, id) };
    const panel = { version: 1, choices: [...'ABCDEFGHIJ'.slice(0, count)], workers };
    const result = await runExactVote(panel, worker => {
      if (worker !== 'third') return answers[worker];
      if (mode === 'plan') {
        needed.push(id);
        return null;
      }
      if (!thirds.has(id)) throw new Error(`missing third answer for ${id}`);
      return letter(thirds.get(id).third, count, id);
    });
    if (mode === 'apply') results.push({ id, answer: result.answer, votes_used: result.called.length });
  }
  if (mode === 'plan') return JSON.stringify(needed) + '\n';
  return results.map(row => JSON.stringify(row) + '\n').join('');
}

try {
  process.stdout.write(await main(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
