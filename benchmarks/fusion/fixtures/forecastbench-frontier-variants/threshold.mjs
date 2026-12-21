import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { readNumericThreshold } from '../../../../scripts/fusion-numeric-chart.mjs';
import { compareThresholds } from '../mega-chart-transfer/threshold.mjs';

const cutoff = 0.5;

export function readerOrder(models, calibration) {
  const [a, b, c] = models;
  const pairs = [[a, b, c], [a, c, b], [b, c, a]].map(order => {
    const [first, second] = order;
    const agreements = calibration.filter(p => (p[first] >= cutoff) === (p[second] >= cutoff)).length;
    return { order, agreements };
  });
  const best = pairs.reduce((prior, pair) => pair.agreements > prior.agreements ? pair : prior);
  return { order: best.order, pairs };
}

function checkCases(rows, models) {
  return rows.map(row => {
    const answers = Object.fromEntries(models.map(m => {
      const p = row.forecasts[m];
      if (!Number.isFinite(p) || p < 0 || p > 1) throw new RangeError('Missing or invalid probability.');
      return [m, String(p)];
    }));
    return { answers, threshold: cutoff, positive: row.outcome };
  });
}

async function compareOrigin(models, cases) {
  const all = await compareThresholds(models, checkCases(cases, models), readNumericThreshold);
  const strata = {};
  for (const [name, rows] of Map.groupBy(cases, row => row.stratum)) {
    strata[name] = await compareThresholds(models, checkCases(rows, models), readNumericThreshold);
  }
  return { all, strata };
}

export async function forecastThresholdReplay({ models, settings, origins }) {
  const october = origins['2026-10-25'], november = origins['2026-11-22'];
  const initial = await compareOrigin(models, october.cases);
  const { order, pairs } = readerOrder(models, october.cases.map(row => row.forecasts));
  const fixed = await compareOrigin(models, november.cases);
  const calibrated = await compareOrigin(order, november.cases);
  return { settings, cutoff, calibrationOrigin: '2026-10-25', heldOrigin: '2026-11-22',
    october: { eligible: october.eligible, dropped: october.dropped, ...initial },
    november: { eligible: november.eligible, dropped: november.dropped, fixed, calibrated },
    order, calibrationPairs: pairs };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await forecastThresholdReplay(JSON.parse(await text(process.stdin))), null, 2));
}
