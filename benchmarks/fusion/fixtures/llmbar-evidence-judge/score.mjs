import { readFile } from 'node:fs/promises';
import { runExactVote } from '../../../../scripts/fusion-exact-vote.mjs';

const [header, ...lines] = (await readFile(new URL('./votes.csv', import.meta.url), 'utf8')).trimEnd().split('\n');
const fields = header.split(',');
const rows = lines.map(line => Object.fromEntries(line.split(',').map((v, i) => [fields[i], v])));
const input = { version: 1, choices: ['A', 'B'],
  workers: ['primary', 'peer', 'third'].map((id, priority) => ({ id, priority, weight: 1 })) };
const panels = { reversed_gpt: ['repeat', 'palm', 'gpt_evidence', 'palm_evidence'], palm: ['gpt_evidence'] };

async function report(cases, opposite, peer, arm) {
  const stats = { items: cases.length, primary: 0, own: 0, ownRescued: 0, ownRegressed: 0,
    fused: 0, rescued: 0, regressed: 0, thirdCalls: 0, logicalCalls: 0, sharedErrors: 0,
    directFormat: 0, ownRescuedVsDirectFormat: 0, ownRegressedVsDirectFormat: 0 };
  for (const row of cases) {
    const bFirst = (parseInt(row.key.slice(0, 2), 16) % 2 === 1) !== opposite;
    const view = bFirst ? '_b' : '_a', other = bFirst ? '_a' : '_b';
    const values = { primary: row['gpt' + view], peer: peer === 'palm' ? row['palm' + view] : row['gpt' + other],
      third: row[arm + view] };
    const result = await runExactVote(input, id => values[id] || null);
    const primary = values.primary === row.answer, own = values.third === row.answer, fused = result.answer === row.answer;
    const called = result.called.includes('third');
    const directFormat = row['vanilla' + view] === row.answer;
    stats.directFormat += directFormat;
    stats.ownRescuedVsDirectFormat += own && !directFormat;
    stats.ownRegressedVsDirectFormat += !own && directFormat;
    stats.primary += primary;
    stats.own += own;
    stats.ownRescued += own && !primary;
    stats.ownRegressed += !own && primary;
    stats.fused += fused;
    stats.rescued += fused && !primary;
    stats.regressed += !fused && primary;
    stats.thirdCalls += called;
    stats.logicalCalls += 2 + Number(called) * (arm.endsWith('_evidence') ? 3 : 1);
    stats.sharedErrors += !called && !primary;
  }
  return stats;
}

const results = {};
for (const [name, opposite] of [['primary', false], ['opposite', true]]) {
  results[name] = {};
  for (const [peer, arms] of Object.entries(panels)) {
    const group = results[name][peer] = {};
    for (const arm of arms) {
      const entry = group[arm] = { all: await report(rows, opposite, peer, arm), splits: {} };
      for (const split of new Set(rows.map(r => r.split))) {
        entry.splits[split] = await report(rows.filter(r => r.split === split), opposite, peer, arm);
      }
    }
  }
}
console.log(JSON.stringify(results, null, 2));
