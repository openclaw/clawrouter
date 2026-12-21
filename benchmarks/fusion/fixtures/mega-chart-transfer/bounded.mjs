import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { medianChartEstimate, parseChartNumber, readNumericChart } from '../../../../scripts/fusion-numeric-chart.mjs';
import { grade } from './numeric.mjs';
import { prefixSplit } from './replay.mjs';

export async function evaluateBands({ models, rows, limits, score, invoke }) {
  if (!rows.length) throw new Error('A bounded replay needs scored observations.');
  const fixed = Object.fromEntries(models.map(m => [m, 0]));
  let fullScore = 0;
  const bands = limits.map(limit => ({ limit, calls: 0, changed: 0, maxDeviation: 0, maxScoreChange: 0, score: 0 }));
  for (const row of rows) {
    if (!Number.isFinite(row.target)) throw new TypeError('Missing finite target.');
    const values = models.map(m => parseChartNumber(row.answers[m]));
    const full = medianChartEstimate(values);
    const reference = score(full, row.target);
    fullScore += reference;
    models.forEach((m, i) => {
      const result = score(values[i], row.target);
      if (row.native && (!Number.isFinite(row.native[m]) || Math.abs(result - row.native[m]) > 1e-12)) {
        throw new Error('Singleton score differs from the native grade.');
      }
      fixed[m] += result;
    });
    for (const band of bands) {
      const read = async model => {
        band.calls++;
        return { choices: [{ finish_reason: 'stop', message: { content: row.answers[model] } }] };
      };
      const { value } = await invoke({ models, read, maxPanelDeviation: band.limit });
      if ((value === null) !== (full === null)) throw new Error('Bounded estimate changed abstention.');
      const deviation = full === null ? 0 : Math.abs(value - full);
      if (deviation > band.limit) throw new Error('Bounded estimate exceeded the requested panel deviation.');
      const result = score(value, row.target);
      band.score += result;
      if (deviation > 0) band.changed++;
      band.maxDeviation = Math.max(band.maxDeviation, deviation);
      band.maxScoreChange = Math.max(band.maxScoreChange, Math.abs(result - reference));
    }
  }
  for (const model of models) fixed[model] /= rows.length;
  for (const band of bands) band.score /= rows.length;
  return { models, items: rows.length, fullCalls: rows.length * models.length,
    fullScore: fullScore / rows.length, fixed, bands };
}

export async function boundedCharts({ panels, rows }) {
  const { held } = prefixSplit(rows);
  const results = [];
  for (const models of panels) {
    const options = { models, limits: [0, 0.001, 0.005, 0.01], score: grade,
      invoke: ({ models, read, maxPanelDeviation }) => readNumericChart({
        models, maxPanelDeviation, question: 'Estimate the requested value.', imageUrl: 'https://example.org/chart.png',
        complete: ({ model }) => read(model),
      }),
    };
    results.push({ all: await evaluateBands({ ...options, rows }), tail: await evaluateBands({ ...options, rows: held }) });
  }
  return results;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await boundedCharts(JSON.parse(await text(process.stdin))), null, 2));
}
