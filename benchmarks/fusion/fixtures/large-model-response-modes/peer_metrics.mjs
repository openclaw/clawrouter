import { tokens } from './peer_vote.mjs';

function count(object, key) {
  return object[key] ??= { cases: 0, correct: 0, wrong: 0, abstained: 0, calls: 0, tokens: 0 };
}

export function addRoute(totals, name, receipts, gold, answer = receipts.at(-1).answer) {
  const t = count(totals, name);
  t.cases++;
  t.calls += receipts.length;
  t.tokens += receipts.reduce((sum, r) => sum + tokens(r), 0);
  t[answer === null ? 'abstained' : answer === gold ? 'correct' : 'wrong']++;
  return answer;
}

export function compareAnswers(totals, name, a, b, gold) {
  const p = totals[name] ??= { cases: 0, changed: 0, rescued: 0, lost: 0 };
  p.cases++;
  if (a !== b) p.changed++;
  if (a === gold && b !== gold) p.rescued++;
  if (a !== gold && b === gold) p.lost++;
}
