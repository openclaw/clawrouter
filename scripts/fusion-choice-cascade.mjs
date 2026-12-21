import { readFile } from 'node:fs/promises';
import { runExactVote } from './fusion-exact-vote.mjs';

const usage = [
  'node scripts/fusion-choice-cascade.mjs next <partial-ballots.jsonl> [--tie-break first|third] [--review-mentioned-options]',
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

async function resolvePair(panel, a, b, thirdAnswer) {
  if (a.answer !== null && a.answer === b.answer && (a.multiple || b.multiple)) {
    return { answer: thirdAnswer() ?? a.answer, votes_used: 3 };
  }
  const answers = { first: a.answer, second: b.answer };
  const result = await runExactVote(panel, worker => worker === 'third' ? thirdAnswer() : answers[worker]);
  return { answer: result.answer, votes_used: result.called.length };
}

async function nextStep(row, panel, reviewMentions, thirdPriority) {
  const observed = {};
  for (const worker of callOrder) {
    if (Object.hasOwn(row, worker)) observed[worker] = readAnswer(row[worker], panel.choices, row.id, reviewMentions);
  }
  const votes_used = Object.keys(observed).length;
  const { first, second, third } = observed;
  if (first && second) {
    let needsThird = false;
    const { answer } = await resolvePair(panel, first, second, () => {
      needsThird = !third;
      return third?.answer ?? null;
    });
    return needsThird ? { next: 'third', votes_used } : { answer, votes_used };
  }
  if (votes_used < 2) {
    if (!first) return { next: 'first', votes_used };
    // On a disputed or missing first ballot, a valid tie-priority reviewer can settle the row alone with it.
    const reviewerNext = thirdPriority && (first.multiple || first.answer === null);
    return { next: reviewerNext ? 'third' : 'second', votes_used };
  }
  // The reviewer and one ordinary voter have answered. An unseen ordinary vote may
  // agree, abstain, or trigger review through its additional mentions.
  const missing = first ? 'second' : 'first';
  let fixed;
  for (const label of [null, ...panel.choices]) {
    const variants = reviewMentions && label !== null ? [false, true] : [false];
    for (const multiple of variants) {
      const possible = { answer: label, multiple };
      const { answer } = await resolvePair(panel, first ?? possible, second ?? possible, () => third.answer);
      if (fixed !== undefined && answer !== fixed) return { next: missing, votes_used };
      fixed = answer;
    }
  }
  return { answer: fixed, votes_used };
}

async function main(args) {
  const [mode, pairsPath, thirdsPath] = args;
  if (mode === '--help' && args.length === 1) return usage + '\n';
  if (!['plan', 'apply', 'next'].includes(mode)) throw new Error(usage);
  const required = mode === 'apply' ? 3 : 2;
  if (args.length < required) throw new Error(usage);
  const { tie, reviewMentions } = options(args.slice(required));
  const tieOrder = tie === 'third' ? ['third', 'first', 'second'] : callOrder;
  const workers = callOrder.map(id => ({ id, weight: 1, priority: tieOrder.indexOf(id) }));
  const pairs = await readRows(pairsPath);
  const thirds = mode === 'apply' ? await readRows(thirdsPath) : null;
  const needed = [];
  const results = [];
  for (const row of pairs.values()) {
    const { id, option_count: count, option_labels: labels, first, second } = row;
    if (!Number.isInteger(count) || count < 2 || count > 10) {
      throw new Error(`option_count must be an integer from 2 to 10 for ${id}`);
    }
    const choices = reviewMentions && labels !== undefined ? labels : [...'ABCDEFGHIJ'.slice(0, count)];
    if (!Array.isArray(choices) || choices.length !== count || new Set(choices).size !== count
      || !choices.every(x => typeof x === 'string' && /^[A-Z0-9]$/.test(x))) {
      throw new Error(`expected distinct single uppercase letters or digits as option_labels for ${id}`);
    }
    const panel = { version: 1, choices, workers };
    if (mode === 'next') {
      results.push({ id, ...await nextStep(row, panel, reviewMentions, tie === 'third') });
      continue;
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
    const decision = await resolvePair(panel, a, b, thirdAnswer);
    if (mode === 'apply') results.push({ id, ...decision });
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
