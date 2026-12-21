import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const metrics = [
  ['horsepower per 1,000 lb (1000 * hp / lb), highest first', r => 1000 * r.hp / r.lb, -1],
  ['fuel consumption (235.215 / mpg) in L/100 km, lowest first', r => 235.215 / r.mpg, 1],
  ['weight per horsepower (lb / hp), lowest first', r => r.lb / r.hp, 1],
  ['displacement per cylinder (cu_in / cyl), highest first', r => r.cu_in / r.cyl, -1],
];

export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function catalogRows(file) {
  const bytes = await readFile(file);
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'),
    '1d56d3fa6da01af9ece2d6397892fe5bb6f47c3d', 'wrong Vega cars.json');
  const rows = JSON.parse(bytes).map((r, i) => ({ id: 'R' + String(i).padStart(3, '0'), name: r.Name,
    hp: r.Horsepower, lb: r.Weight_in_lbs, mpg: r.Miles_per_Gallon, cu_in: r.Displacement, cyl: r.Cylinders }))
    .filter(r => [r.hp, r.lb, r.mpg, r.cu_in, r.cyl].every(v => Number.isFinite(v) && v > 0))
    .map(r => ({ ...r, key: hash(['catalog-repair-v1', r.id]) })).sort((a,b) => a.key.localeCompare(b.key, 'en'));
  return rows;
}

export async function cases(file) {
  const rows = await catalogRows(file);
  assert.ok(rows.length >= 112);
  return Array.from({ length: 16 }, (_, id) => {
    const [metric, value, direction] = metrics[id % metrics.length];
    const group = rows.slice(id * 7, id * 7 + 7);
    const lines = group.map(r => [r.id, r.name, r.hp, r.lb, r.mpg, r.cu_in, r.cyl].join('\t'));
    const request = [
      'Prepare a three-row vehicle shortlist for a spreadsheet import from the seven historical measurements below.',
      'Rank by ' + metric + '. Compare before rounding. Break exact ties by ascending row ID.',
      'Return exactly three lines as R000 | 12.3, replacing the example ID and value. Include one decimal place on every value and no other text.',
      'id\tname\thp\tlb\tmpg\tcu_in\tcyl', ...lines,
    ].join('\n');
    const expected = group.map(r => ({ id: r.id, number: value(r) }))
      .sort((a,b) => direction * (a.number - b.number) || a.id.localeCompare(b.id)).slice(0,3);
    return { id, request, expected };
  });
}

export function importable(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  return lines.length === 3 && lines.every(line => /^R\d{3} \| \d+\.\d$/.test(line))
    && new Set(lines.map(line => line.slice(0, 4))).size === 3;
}

export function observedRows(answer) {
  if (answer.done !== 'stop') return [];
  return [...answer.text.matchAll(/\bR\d{3}\b/gi)].map(mention => {
    // Each value belongs to the row it follows. Leave unsupported values unknown.
    const after = answer.text.slice(mention.index + mention[0].length).split(/[\r\n]/, 1)[0];
    const cell = after.match(/^[\s|:;=,\u2013\u2014*()\x60]*([+]?(?:\d+(?:\.\d+)?|\.\d+))(?=[\s|;*\x60)]|,(?!\d)|$)/);
    const number = cell ? Number(cell[1]) : NaN;
    return { id: mention[0].toUpperCase(), number: Number.isFinite(number) ? number : null };
  });
}

export function factsFor(rows, item) {
  const rank = rows.length === item.expected.length && rows.every((row,i) => row.id === item.expected[i].id);
  const facts = rank && rows.every((row,i) => row.number !== null && Math.abs(row.number - item.expected[i].number) <= 0.0500000001);
  return { rank, facts };
}

export function grade(answer, item) {
  const format = answer.done === 'stop' && importable(answer.text);
  const { facts } = factsFor(observedRows(answer), item);
  return { format, facts, joint:format && facts };
}

export function explicitDecline(text) {
  const opening = text.trim().replaceAll('’', "'").toLowerCase();
  return opening.includes("this content can't be shown")
    || /^(?:(?:i(?:'m| am) sorry|sorry)[,.:!\s]+)?(?:i (?:cannot|can't|won't|am unable to)|i(?:'m| am) (?:unable|not able) to)\s+(?:assist|help|comply|provide|complete|fulfi[l]{1,2}|answer|perform|process|carry out)\b/.test(opening);
}
