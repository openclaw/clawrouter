export function* sourceTerms(text) {
  const runs = text.normalize('NFC').toLowerCase().matchAll(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu);
  for (const [run] of runs) {
    if (!/^\p{Script=Han}/u.test(run)) {
      yield run;
      continue;
    }
    let previous = '';
    let paired = false;
    for (const character of run) {
      if (previous) {
        yield previous + character;
        paired = true;
      }
      previous = character;
    }
    if (!paired) yield previous;
  }
}

function frequencies(text) {
  const counts = new Map();
  for (const term of sourceTerms(text)) counts.set(term, (counts.get(term) ?? 0) + 1);
  return counts;
}

export function rankHistoryExamples(source, examples, eligible) {
  const documents = eligible.map(index => frequencies(examples[index].source));
  const df = new Map();
  for (const doc of documents) {
    for (const term of doc.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const admissible = new Set(eligible);
  for (let i = 0; i < examples.length; i++) {
    if (admissible.has(i)) continue;
    const sharedTerms = new Set();
    for (const term of sourceTerms(examples[i].source)) {
      if (df.has(term)) sharedTerms.add(term);
    }
    for (const term of sharedTerms) df.set(term, df.get(term) + 1);
  }
  const idf = new Map();
  for (const [term, count] of df) idf.set(term, 1 + Math.log((examples.length + 1) / (count + 1)));
  const query = frequencies(source);
  const scores = documents.map((doc, index) => {
    let dot = 0;
    let squaredLength = 0;
    for (const term of [...doc.keys()].sort()) {
      const weight = idf.get(term);
      const value = weight * doc.get(term);
      dot += value * weight * (query.get(term) ?? 0);
      squaredLength += value * value;
    }
    return { index: eligible[index], score: squaredLength ? dot / Math.sqrt(squaredLength) : 0 };
  });
  return scores.sort((a, b) => b.score - a.score || a.index - b.index).map(row => row.index);
}
