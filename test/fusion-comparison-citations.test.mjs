import assert from 'node:assert/strict';
import test from 'node:test';
import { bindComparisonCitations } from '../scripts/fusion-comparison-citations.mjs';

const fields = [{ id: 'ram', subject: 'laptop G11' }, { id: 'slot', subject: 'laptop G11' }];
const spans = [
  { id: 'p1', subject: 'laptop G11' }, { id: 'p2', subject: 'laptop G1i' }, { id: 'p3', subject: null },
];
const bind = selections => bindComparisonCitations({ fields, spans, selections });

test('binds an admitted citation to the caller-owned requested subject and preserves field order', () => {
  assert.deepEqual(bind([{ fieldId: 'slot', spanId: 'p1' }, { fieldId: 'ram', spanId: 'p1' }]), [
    { fieldId: 'ram', status: 'bound', spanId: 'p1' }, { fieldId: 'slot', status: 'bound', spanId: 'p1' },
  ]);
});

test('withholds spans from another generation or an unscoped page', () => {
  assert.deepEqual(bind([{ fieldId: 'ram', spanId: 'p2', subject: 'laptop G11' }, { fieldId: 'slot', spanId: 'p3' }]), [
    { fieldId: 'ram', status: 'different-subject', spanId: null }, { fieldId: 'slot', status: 'unknown-subject', spanId: null },
  ]);
});

test('keeps missing, abstained, unseen and repeated responses distinct', () => {
  assert.deepEqual(bind([null, { fieldId: 'unused', spanId: 'p1' }, { fieldId: 'ram', spanId: '' }]), [
    { fieldId: 'ram', status: 'abstained', spanId: null }, { fieldId: 'slot', status: 'missing', spanId: null },
  ]);
  assert.deepEqual(bind([{ fieldId: 'slot', spanId: 'p4' }, { fieldId: 'ram', spanId: 'p1' }, { fieldId: 'ram', spanId: 'p1' }]), [
    { fieldId: 'ram', status: 'duplicate', spanId: null }, { fieldId: 'slot', status: 'unavailable', spanId: null },
  ]);
});

test('rejects ambiguous caller declarations and treats IDs as literal strings', () => {
  for (const input of [{ fields: [fields[0], fields[0]], spans }, { fields, spans: [spans[0], spans[0]] },
    { fields: [null], spans }, { fields, spans: [{ id: 'x' }] }]) {
    assert.throws(() => bindComparisonCitations({ ...input, selections: [] }), TypeError);
  }
  const result = bindComparisonCitations({
    fields: [{ id: '__proto__', subject: 'A' }], spans: [{ id: 'constructor', subject: 'A' }],
    selections: [{ fieldId: '__proto__', spanId: 'constructor' }],
  });
  assert.equal(result[0].spanId, 'constructor');
});
