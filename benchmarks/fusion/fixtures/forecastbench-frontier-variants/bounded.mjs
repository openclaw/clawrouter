import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { evaluateBands } from '../mega-chart-transfer/bounded.mjs';
import { readNumericEstimate } from '../../../../scripts/fusion-numeric-chart.mjs';

function brier(value, target) {
  if (!Number.isFinite(value) || value < 0 || value > 1 || (target !== 0 && target !== 1)) {
    throw new RangeError('Expected an original probability and binary outcome.');
  }
  return (value - target) ** 2;
}

export async function boundedForecastReplay({ models, rows, ...source }) {
  async function evaluate(group) {
    const result = await evaluateBands({ models, rows: group, score: brier,
      limits: [0, 0.01, 0.025, 0.05], invoke: readNumericEstimate });
    const baseRateBrier = group.reduce((sum, r) => sum + brier(r.baseRate, r.target), 0) / group.length;
    return { ...result, baseRateBrier };
  }
  const all = await evaluate(rows);
  const strata = {};
  for (const [name, group] of Map.groupBy(rows, r => r.stratum)) strata[name] = await evaluate(group);
  return { ...source, all, strata };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await boundedForecastReplay(JSON.parse(await text(process.stdin))), null, 2));
}
