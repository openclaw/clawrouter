import { rankHistoryExamples } from './fusion-history-relevance.mjs';

function normalize(text) {
  return text.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function words(text) {
  return normalize(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function validateExample(example) {
  if (![example?.source, example?.target].every(value => typeof value === 'string' && value.trim())) {
    throw new TypeError('Each example needs nonempty source and target text.');
  }
}

export function createExampleRetriever(examples) {
  if (!Array.isArray(examples)) throw new TypeError('Provide an array of bilingual examples.');
  const entries = [];
  const seen = new Set();
  const documentFrequency = new Map();
  let totalLength = 0;
  for (const example of examples) {
    validateExample(example);
    const { source, target } = example;
    const key = JSON.stringify([normalize(source), normalize(target)]);
    if (seen.has(key)) continue;
    seen.add(key);
    const tokens = words(source);
    const frequencies = new Map();
    for (const term of tokens) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    for (const term of frequencies.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    entries.push({ example: { source, target }, frequencies, length: tokens.length });
    totalLength += tokens.length;
  }
  const averageLength = totalLength / entries.length;
  return function retrieve(source, maxExamples = 2, maxUnits = Infinity) {
    if (typeof source !== 'string') throw new TypeError('Provide source text to retrieve examples.');
    if (!Number.isSafeInteger(maxExamples) || maxExamples < 0) throw new RangeError('maxExamples must be a nonnegative integer.');
    if (maxExamples === 0 || maxUnits === 0 || totalLength === 0) return [];
    const query = new Set(words(source));
    const matches = [];
    for (const [index, entry] of entries.entries()) {
      let score = 0;
      const lengthPenalty = 1.2 * (0.25 + 0.75 * entry.length / averageLength);
      for (const term of query) {
        const frequency = entry.frequencies.get(term);
        if (!frequency) continue;
        const df = documentFrequency.get(term);
        const idf = Math.log1p((entries.length - df + 0.5) / (df + 0.5));
        score += idf * frequency * 2.2 / (frequency + lengthPenalty);
      }
      if (score > 0) matches.push({ index, score });
    }
    matches.sort((a, b) => b.score - a.score || a.index - b.index);
    const selected = [];
    let remaining = maxUnits;
    for (const { index } of matches) {
      const example = entries[index].example;
      const units = example.source.length + example.target.length;
      if (units > remaining) continue;
      selected.push({ ...example });
      remaining -= units;
      if (selected.length >= maxExamples || remaining === 0) break;
    }
    return selected;
  };
}

function historyPairSize(example, remaining) {
  let size = 0;
  for (const text of [example.source, example.target]) {
    for (const _point of text) {
      size += 1;
      if (size > remaining) return size;
    }
  }
  return size;
}

function relevantHistoryOrder(source, examples, limit, budget, maxUnits) {
  const eligible = [];
  let total = 0;
  let totalUnits = 0;
  for (const [index, example] of examples.entries()) {
    const units = example.source.length + example.target.length;
    if (units > maxUnits) continue;
    const size = historyPairSize(example, budget);
    if (size <= budget) {
      eligible.push(index);
      total += size;
      totalUnits += units;
    }
  }
  if (eligible.length <= limit && total <= budget && totalUnits <= maxUnits) return eligible;
  return rankHistoryExamples(source, examples, eligible);
}

export function translationExamples({ source, examples = [], exampleMode = 'retrieve', maxExamples, historyCharacterBudget }, maxUnits = Infinity) {
  if (exampleMode === 'retrieve') {
    if (historyCharacterBudget !== undefined) throw new Error('historyCharacterBudget requires a history mode.');
    return createExampleRetriever(examples)(source, maxExamples, maxUnits);
  }
  const relevant = exampleMode === 'relevant-history';
  if (!relevant && exampleMode !== 'history') throw new Error('exampleMode must be retrieve, history, or relevant-history.');
  if (!Array.isArray(examples)) throw new TypeError('Provide an array of bilingual examples.');
  const limit = maxExamples === undefined ? examples.length : maxExamples;
  const budget = historyCharacterBudget === undefined ? 80_000 : historyCharacterBudget;
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('maxExamples must be a nonnegative integer.');
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('historyCharacterBudget must be a nonnegative integer.');
  for (const example of examples) validateExample(example);
  if (limit === 0 || budget === 0 || maxUnits === 0) return [];
  const order = relevant ? relevantHistoryOrder(source, examples, limit, budget, maxUnits) : examples.keys();
  const chosen = [];
  let remaining = budget;
  let remainingUnits = maxUnits;
  for (const index of order) {
    if (chosen.length >= limit || remaining === 0 || remainingUnits === 0) break;
    const example = examples[index];
    const units = example.source.length + example.target.length;
    if (units > remainingUnits) continue;
    const size = historyPairSize(example, remaining);
    if (size > remaining) continue;
    chosen.push(index);
    remaining -= size;
    remainingUnits -= units;
  }
  if (relevant) chosen.sort((a, b) => a - b);
  return chosen.map(index => ({ source: examples[index].source, target: examples[index].target }));
}
