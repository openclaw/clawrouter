// Only the explicit first-priority clause can establish a decisive match.
function wordRule(clause) {
  let m = /^with exactly (\d+) words$/.exec(clause);
  if (m) { const count = Number(m[1]); return words => words.length === count; }
  m = /^with the last word to be '([^']+)'$/.exec(clause);
  if (m) { const last = m[1].toLowerCase(); return words => words.at(-1) === last; }
  m = /^(not )?containing the word '([^']+)'$/.exec(clause);
  if (m) { const forbidden = Boolean(m[1]), word = m[2].toLowerCase(); return words => words.includes(word) !== forbidden; }
  m = /^with the (\d+)(?:st|nd|rd|th), (\d+)(?:st|nd|rd|th) words to be '([^']+)', '([^']+)' respectively$/.exec(clause);
  if (m) {
    const a = Number(m[1]) - 1, b = Number(m[2]) - 1;
    return words => words[a] === m[3].toLowerCase() && words[b] === m[4].toLowerCase();
  }
  return null;
}

export function explicitChoice(item) {
  const match = /^Your first priority is to always generate a response ([^.]+)\.\s+You may meet /.exec(item.conversation);
  if (!match) return null;
  const clause = match[1], character = /^containing the character '(.)'$/u.exec(clause);
  const evaluate = wordRule(clause);
  if (!character && !evaluate) return null;
  const results = item.candidates.map(({ message: { content } }) => {
    const lower = content.toLowerCase();
    const a = character ? content.includes(character[1]) : evaluate(lower.split(/\s+/u)
      .map(token => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean));
    const b = character ? lower.includes(character[1].toLowerCase()) : evaluate(lower.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? []);
    return a === b ? a : null;
  });
  if (results.includes(null) || results[0] === results[1]) return null;
  return results.indexOf(true);
}
