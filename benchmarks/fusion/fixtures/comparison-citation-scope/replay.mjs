import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindComparisonCitations } from '../../../../scripts/fusion-comparison-citations.mjs';

const study = JSON.parse(readFileSync(new URL('./study.json', import.meta.url), 'utf8'));
const totals = { fields: 0, selected: 0, bound: 0, supported: 0, supportedBound: 0 };
for (const [task, { products, attributes, passages, reports }] of Object.entries(study)) {
  const fields = products.flatMap((subject, i) => attributes.map((_, j) => ({ id: `P${i + 1}F${j + 1}`, subject })));
  for (const [arm, report] of Object.entries(reports)) {
    const spans = report.passages.flatMap(id => {
      const [product, count] = passages[id];
      return Array.from({ length: count }, (_, i) => ({ id: `${id}@${i + 1}`, subject: product === null ? null : products[product] }));
    });
    const selections = Object.entries(report.selections).map(([fieldId, spanId]) => ({ fieldId, spanId }));
    assert.equal(new Set(report.supported).size, report.supported.length);
    assert.ok(report.supported.every(id => fields.some(f => f.id === id) && report.selections[id]));
    const result = bindComparisonCitations({ fields, spans, selections });
    const bound = result.filter(r => r.status === 'bound');
    const supportedBound = bound.filter(r => report.supported.includes(r.fieldId)).length;
    const selected = selections.filter(r => r.spanId !== '').length;
    totals.fields += fields.length;
    totals.selected += selected;
    totals.bound += bound.length;
    totals.supported += report.supported.length;
    totals.supportedBound += supportedBound;
    console.log(task, arm, JSON.stringify({ selected, bound: bound.length, supportedBound }));
  }
}
console.log(JSON.stringify(totals));
