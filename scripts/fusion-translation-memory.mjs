function normalize(text) {
  return text.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function words(text) {
  return normalize(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

export function createExampleRetriever(examples) {
  if (!Array.isArray(examples)) throw new TypeError('Provide an array of bilingual examples.');
  const entries = [];
  const seen = new Set();
  const documentFrequency = new Map();
  let totalLength = 0;
  for (const example of examples) {
    if (![example?.source, example?.target].every(value => typeof value === 'string' && value.trim())) {
      throw new TypeError('Each example needs nonempty source and target text.');
    }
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
  return function retrieve(source, maxExamples = 2) {
    if (typeof source !== 'string') throw new TypeError('Provide source text to retrieve examples.');
    if (!Number.isSafeInteger(maxExamples) || maxExamples < 0) throw new RangeError('maxExamples must be a nonnegative integer.');
    if (maxExamples === 0 || totalLength === 0) return [];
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
    return matches.slice(0, maxExamples).map(({ index }) => ({ ...entries[index].example }));
  };
}
