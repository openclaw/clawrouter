import { readFile } from 'node:fs/promises';
import { runExactVote } from './fusion-exact-vote.mjs';

const usage = [
  'node scripts/fusion-choice-cascade.mjs plan <pairs.jsonl> [--tie-break first|third] [--review-mentioned-options]',
  'node scripts/fusion-choice-cascade.mjs apply <pairs.jsonl> <thirds.jsonl> [--tie-break first|third] [--review-mentioned-options]',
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

function readAnswer(value, choices, id, reviewMentions) {
  if (!reviewMentions) return { answer: letter(value, choices.length, id), multiple: false };
  if (value === null) return { answer: null, multiple: false };
  if (typeof value !== 'string') throw new Error(`expected a string or null answer for ${id}`);
  let last = null;
  const mentioned = new Set();
  for (const match of value.matchAll(/\(\s*([a-zA-Z0-9])\s*\)/g)) {
    last = match[1].toUpperCase();
    if (choices.includes(last)) mentioned.add(last);
  }
  return { answer: choices.includes(last) ? last : null, multiple: mentioned.size > 1 };
}

function options(args) {
  let tie, reviewMentions = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--tie-break' && tie === undefined && ['first', 'third'].includes(args[i + 1])) {
      tie = args[++i];
    } else if (args[i] === '--review-mentioned-options' && !reviewMentions) {
      reviewMentions = true;
    } else {
      throw new Error(usage);
    }
  }
  return { tie, reviewMentions };
}

async function main(args) {
  const [mode, pairsPath, thirdsPath] = args;
  if (mode === '--help' && args.length === 1) return usage + '\n';
  if (mode !== 'plan' && mode !== 'apply') throw new Error(usage);
  const required = mode === 'plan' ? 2 : 3;
  if (args.length < required) throw new Error(usage);
  const { tie, reviewMentions } = options(args.slice(required));
  const tieOrder = tie === 'third' ? ['third', 'first', 'second'] : callOrder;
  const workers = callOrder.map(id => ({ id, weight: 1, priority: tieOrder.indexOf(id) }));
  const pairs = await readRows(pairsPath);
  const thirds = mode === 'apply' ? await readRows(thirdsPath) : null;
  const needed = [];
  const results = [];
  for (const { id, option_count: count, option_labels: labels, first, second } of pairs.values()) {
    if (!Number.isInteger(count) || count < 2 || count > 10) {
      throw new Error(`option_count must be an integer from 2 to 10 for ${id}`);
    }
    const choices = reviewMentions && labels !== undefined ? labels : [...'ABCDEFGHIJ'.slice(0, count)];
    if (!Array.isArray(choices) || choices.length !== count || new Set(choices).size !== count
      || !choices.every(x => typeof x === 'string' && /^[A-Z0-9]$/.test(x))) {
      throw new Error(`expected distinct single uppercase letters or digits as option_labels for ${id}`);
    }
    const a = readAnswer(first, choices, id, reviewMentions);
    const b = readAnswer(second, choices, id, reviewMentions);
    function thirdAnswer() {
      if (mode === 'plan') {
        needed.push(id);
        return null;
      }
      if (!thirds.has(id)) throw new Error(`missing third answer for ${id}`);
      return readAnswer(thirds.get(id).third, choices, id, reviewMentions).answer;
    }
    if (a.answer !== null && a.answer === b.answer && (a.multiple || b.multiple)) {
      const answer = thirdAnswer() ?? a.answer;
      if (mode === 'apply') results.push({ id, answer, votes_used: 3 });
    } else {
      const panel = { version: 1, choices, workers };
      const answers = { first: a.answer, second: b.answer };
      const result = await runExactVote(panel, worker => worker === 'third' ? thirdAnswer() : answers[worker]);
      if (mode === 'apply') results.push({ id, answer: result.answer, votes_used: result.called.length });
    }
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
