import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { medianChartEstimate, parseChartNumber, readChartThreshold } from '../../../../scripts/fusion-numeric-chart.mjs';
import { prefixSplit } from './replay.mjs';

function decision(value, threshold) {
  return value === null ? null : value >= threshold;
}

function confusion(predictions, truth) {
  const counts = { tp: 0, fp: 0, tn: 0, fn: 0, abstained: 0 };
  for (const [i, value] of predictions.entries()) {
    if (value === null) counts.abstained++;
    else if (value) counts[truth[i] ? 'tp' : 'fp']++;
    else counts[truth[i] ? 'fn' : 'tn']++;
  }
  return { ...counts, correct: counts.tp + counts.tn };
}

export async function compareThresholds(models, cases, run) {
  const predictions = new Map([...models, 'fullMedian', 'thresholdPanel', 'alwaysBelow'].map(arm => [arm, []]));
  const truth = [];
  const byModel = Object.fromEntries(models.map(m => [m, 0]));
  let exactNumberCalls = 0;
  for (const { answers, threshold, positive } of cases) {
    if (typeof positive !== 'boolean') throw new TypeError('Missing binary outcome.');
    const values = models.map(model => parseChartNumber(answers[model]));
    const full = decision(medianChartEstimate(values), threshold);
    const observed = [];
    const read = async model => {
      observed.push(model);
      return { choices: [{ finish_reason: 'stop', message: { content: answers[model] } }] };
    };
    const result = await run({ models, threshold, read });
    if (full !== result.atOrAbove) throw new Error('Early exit changed the full-panel decision.');
    for (const model of observed) byModel[model]++;
    exactNumberCalls += values[0] !== null && values[0] === values[1] ? 2 : 3;
    models.forEach((model, i) => predictions.get(model).push(decision(values[i], threshold)));
    predictions.get('fullMedian').push(full);
    predictions.get('thresholdPanel').push(result.atOrAbove);
    predictions.get('alwaysBelow').push(false);
    truth.push(positive);
  }
  return {
    models, items: truth.length, positives: truth.filter(Boolean).length,
    calls: { full: 3 * truth.length, exactNumber: exactNumberCalls,
      decision: Object.values(byModel).reduce((a, b) => a + b, 0), byModel },
    decisions: Object.fromEntries(Array.from(predictions, ([arm, values]) => [arm, confusion(values, truth)])),
  };
}

export async function chartThresholdReplay({ panels, rows }) {
  if (rows.some(row => !Number.isFinite(row.target))) throw new TypeError('Missing numeric reference.');
  const { train, held, beforePurge } = prefixSplit(rows);
  const groups = Map.groupBy(train, row => row.task);
  const thresholds = Object.fromEntries(Array.from(groups, ([task, items]) =>
    [task, medianChartEstimate(items.map(row => row.target))]));
  const cases = held.map(row => ({
    answers: row.answers, threshold: thresholds[row.task], positive: row.target >= thresholds[row.task],
  }));
  const results = [];
  for (const panel of panels) {
    results.push(await compareThresholds(panel, cases, ({ models, threshold, read }) => readChartThreshold({
      models, threshold, imageUrl: 'https://example.org/chart.png', question: 'Estimate the requested value.',
      complete: ({ model }) => read(model),
    })));
  }
  return { thresholds, calibration: train.length, removed: beforePurge - train.length, panels: results };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await chartThresholdReplay(JSON.parse(await text(process.stdin))), null, 2));
}
