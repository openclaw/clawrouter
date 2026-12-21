import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { medianChartEstimate, parseChartNumber, readNumericChart } from '../../../../scripts/fusion-numeric-chart.mjs';

export function grade(value, target) {
  return value === null ? 0 : Math.max(0, 1 - Math.abs(value - target) / 0.1);
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function summarize(records, panel) {
  const arms = Object.keys(records[0].scores);
  const avg = arm => mean(records.map(row => row.scores[arm]));
  const best = panel.reduce((a, b) => avg(a) >= avg(b) ? a : b);
  const tasks = Map.groupBy(records, row => row.task);
  const scores = {};
  for (const arm of arms) {
    const differences = records.map(row => row.scores[arm] - row.scores[best]);
    scores[arm] = {
      micro: avg(arm),
      macro: mean(Array.from(tasks.values(), rows => mean(rows.map(r => r.scores[arm])))),
      wins: differences.filter(d => d > 1e-12).length, losses: differences.filter(d => d < -1e-12).length,
    };
  }
  return { cases: records.length, bestFixed: best, scores,
    conditionalCalls: records.reduce((total, row) => total + row.calls, 0),
    abstentions: Object.fromEntries(panel.map(m => [m, records.filter(r => r.values[m] === null).length])) };
}

async function scorePanel(rows, panel) {
  const records = [];
  for (const { task, index, target, native, answers } of rows) {
    if (!Number.isFinite(target)) throw new RangeError('Invalid numeric chart reference.');
    const values = Object.fromEntries(panel.map(model => [model, parseChartNumber(answers[model])]));
    const scores = {};
    for (const model of panel) {
      scores[model] = grade(values[model], target);
      if (!Number.isFinite(native[model]) || Math.abs(scores[model] - native[model]) > 1e-12) {
        throw new Error(`Native grade mismatch on ${task}/${index}/${model}.`);
      }
    }
    const conditional = await readNumericChart({
      models: panel, imageUrl: 'https://example.org/chart.png', question: 'Estimate the requested value.',
      complete: async ({ model }) => ({
        choices: [{ finish_reason: 'stop', message: { content: answers[model] } }],
      }),
    });
    scores.pair = grade(medianChartEstimate(panel.slice(0, 2).map(m => values[m])), target);
    scores.median = grade(medianChartEstimate(Object.values(values)), target);
    scores.mean = grade(mean(Object.values(values).filter(Number.isFinite)), target);
    scores.conditional = grade(conditional.value, target);
    records.push({ task, index, scores, values, calls: conditional.observations.length });
  }
  const tasks = Map.groupBy(records, r => r.task);
  const tail = Array.from(tasks.values(), group => group.toSorted((a, b) => a.index - b.index)
    .slice(-Math.ceil(group.length / 5))).flat();
  return {
    panel, all: summarize(records, panel), tail: summarize(tail, panel),
    tasks: Object.fromEntries(Array.from(tasks, ([task, group]) => [task, summarize(group, panel)])),
  };
}

export async function numericReplay({ rows, models, panels }) {
  const reports = [];
  for (const panel of panels) reports.push(await scorePanel(rows, panel));
  return { models, panels: reports };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await numericReplay(JSON.parse(await text(process.stdin))), null, 2));
}
