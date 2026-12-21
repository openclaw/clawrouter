import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { fitChartFieldProfile } from '../../../../scripts/fusion-chart-reader.mjs';

function grouped(rows, field) {
  return Map.groupBy(rows, row => row[field]);
}

export function removeSharedImages(train, held) {
  const reserved = new Set(held.flatMap(row => row.images));
  return train.filter(row => row.images.every(image => !reserved.has(image)));
}

export function prefixSplit(rows) {
  const train = [], held = [];
  for (const items of grouped(rows, 'task').values()) {
    const sorted = items.toSorted((a, b) => a.index - b.index);
    const cutoff = sorted.length - Math.ceil(sorted.length / 5);
    train.push(...sorted.slice(0, cutoff));
    held.push(...sorted.slice(cutoff));
  }
  return { train: removeSharedImages(train, held), held, beforePurge: train.length };
}

function fit(models, training, field, perfect) {
  const records = training.map(row => ({
    field: row[field],
    scores: perfect ? Object.fromEntries(models.map(m => [m, Number(row.scores[m] === 1)])) : row.scores,
  }));
  return fitChartFieldProfile(models, records, { allowPartialCredit: !perfect });
}

function choose(models, train, held, field) {
  const pooled = train.map(row => ({ ...row, group: 'all' }));
  const fallback = fit(models, pooled, 'group', false).modelByField.all ?? models[0];
  const perfectFallback = fit(models, pooled, 'group', true).modelByField.all ?? models[0];
  const native = fit(models, train, field, false);
  const perfect = fit(models, train, field, true);
  return held.map(row => ({
    row, global: fallback,
    native: native.modelByField[row[field]] ?? fallback, perfect: perfect.modelByField[row[field]] ?? perfectFallback,
    covered: Object.hasOwn(native.modelByField, row[field]),
  }));
}

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function summarize(models, cases, names) {
  const fixed = Object.fromEntries(models.map(m => [m, mean(cases.map(({row}) => row.scores[m]))]));
  const best = models.reduce((a, b) => fixed[a] >= fixed[b] ? a : b);
  const arms = {};
  for (const name of [...models, ...names]) {
    const scores = [], fields = new Map(), calls = {};
    let wins = 0, losses = 0;
    for (const item of cases) {
      const model = models.includes(name) ? name : item[name];
      const row = item.row;
      const score = row.scores[model];
      scores.push(score);
      if (!fields.has(row.task)) fields.set(row.task, []);
      fields.get(row.task).push(score);
      calls[model] = (calls[model] ?? 0) + 1;
      if (score > row.scores[best]) wins++;
      if (score < row.scores[best]) losses++;
    }
    arms[name] = { micro: mean(scores), taskBalanced: mean(Array.from(fields.values(), mean)), calls, wins, losses };
  }
  return {
    items: cases.length, covered: cases.filter(x => x.covered).length, bestFixed: best,
    oracle: mean(cases.map(({row}) => Math.max(...Object.values(row.scores)))), arms,
  };
}

export function replay({ models, calibration, target }) {
  const source = fitChartFieldProfile(models, calibration);
  const transport = target.map(row => ({
    row,
    covered: Object.hasOwn(source.modelByField, row.field),
    source: source.modelByField[row.field] ?? source.model,
  }));
  const split = prefixSplit(target);
  const prefix = choose(models, split.train, split.held, 'task');
  const heldDomains = [], folds = {};
  for (const [domain, held] of grouped(target, 'domain')) {
    const other = target.filter(row => row.domain !== domain);
    const training = removeSharedImages(other, held);
    heldDomains.push(...choose(models, training, held, 'intent'));
    folds[domain] = { training: training.length, held: held.length, removed: other.length - training.length };
  }
  return {
    models, calibrationItems: calibration.length,
    distinctImagePaths: new Set(target.flatMap(row => row.images)).size,
    tasks: Object.fromEntries(Array.from(grouped(target, 'task'), ([task, rows]) => [task, rows.length])),
    fractionalScores: target.flatMap(r => Object.values(r.scores)).filter(x => x > 0 && x < 1).length,
    source: summarize(models, transport, ['source']),
    tail: { training: split.train.length, removed: split.beforePurge - split.train.length,
      ...summarize(models, prefix, ['global', 'native', 'perfect']) },
    domain: { folds, ...summarize(models, heldDomains, ['global', 'native', 'perfect']) },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(replay(JSON.parse(await text(process.stdin))), null, 2));
}
