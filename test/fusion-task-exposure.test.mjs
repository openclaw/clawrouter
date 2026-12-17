import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {auditTaskExposure} from '../scripts/fusion-task-exposure.mjs';

const instanceId = 'example__client-42';
const manifest = (id, value) => ({id, content: JSON.stringify(value)});
const audit = (manifests, options = {}) => auditTaskExposure({instanceId, manifests, inventoryComplete: true, ...options});

test('finds historical selection and both exclusion layouts with source pointers', () => {
  const manifests = [manifest('batch.json', {selectedIds: ['example__client-41', instanceId]}),
    manifest('selection.json', {excludedIds: [instanceId]}),
    manifest('holdout.json', {excludedTaskIds: [instanceId]})];
  const result = audit(manifests);
  assert.equal(result.status, 'recorded');
  assert.deepEqual(result.events.map(({event, pointer}) => ({event, pointer})), [
    {event: 'selected', pointer: '/selectedIds/1'}, {event: 'excluded', pointer: '/excludedIds/0'},
    {event: 'excluded', pointer: '/excludedTaskIds/0'},
  ]);
  assert.equal(result.events[0].sha256, createHash('sha256').update(manifests[0].content).digest('hex'));
  assert.deepEqual(result.events.map(x => x.manifest), ['batch.json', 'selection.json', 'holdout.json']);
});

test('normalizes row, standalone and contract-map identities without reading contract values', () => {
  const result = audit([manifest('a', {selected: [{instanceId}]}), manifest('b', {rows: [{instance_id: instanceId}]}),
    manifest('c', {instance_id: instanceId}), manifest('d', {contracts: {[instanceId]: 'opaque-reference'}})]);
  assert.equal(result.events.length, 4);
  assert.equal(result.events[3].event, 'contract-recorded');
  assert.equal(result.events[3].pointer, '/contracts/example__client-42');
  assert(!JSON.stringify(result).includes('opaque-reference'));
});

test('does not turn selection or exclusion into model execution', () => {
  const result = audit([manifest('states', {selectedIds: [instanceId], excludedIds: [{instanceId, reason: 'already selected'}],
    attemptedIds: [instanceId], bodyInspectedIds: [instanceId], patchInspectedIds: [instanceId]})]);
  assert.deepEqual(result.events.map(x => x.event), ['selected', 'excluded', 'model-attempted', 'body-inspected', 'patch-inspected']);
  assert.equal(result.events[1].reason, 'already selected');
});

test('same base revision does not equate different tasks', () => {
  const result = audit([manifest('other', {instanceId: 'example__client-43', base: {sha: 'a'.repeat(40)}})]);
  assert.equal(result.events.length, 0);
  assert.equal(result.status, 'unknown');
});

test('absent task remains unknown unless caller supplies a complete inventory', () => {
  assert.equal(audit([], {inventoryComplete: false}).status, 'unknown');
  assert.equal(audit([]).status, 'unseen-in-supplied-inventory');
});

for (const [name, manifests, options, reason] of [
  ['missing', [{id: 'missing'}], {}, 'manifest-unavailable'],
  ['malformed', [{id: 'malformed', content: '{'}], {}, 'invalid-metadata-json'],
  ['unknown schema', [manifest('unknown', {newSelectionFormat: []})], {}, 'unknown-metadata-schema'],
  ['oversized', [manifest('large', {selectedIds: []})], {maxManifestBytes: 1}, 'manifest-byte-limit'],
  ['count limit', [manifest('a', {selectedIds: []}), manifest('b', {selectedIds: [instanceId]})], {maxManifests: 1}, 'manifest-limit'],
  ['bad list', [manifest('bad', {selectedIds: instanceId})], {}, 'invalid-task-list'],
  ['bad row', [manifest('bad', {rows: [{}]})], {}, 'invalid-task-record'],
  ['bad contracts', [manifest('bad', {contracts: []})], {}, 'invalid-contract-map'],
]) test(`${name} prevents absence from certifying an unseen task`, () => {
  const result = audit(manifests, options);
  assert.equal(result.status, 'unknown');
  assert(result.omissions.some(x => x.reason === reason));
});

test('historical matches survive incomplete inventory without hiding omissions', () => {
  const result = audit([manifest('seen', {selectedIds: [instanceId]}), {id: 'missing'}]);
  assert.equal(result.status, 'recorded');
  assert.equal(result.inventoryComplete, false);
  assert.equal(result.omissions.length, 1);
});

test('rejects ambiguous manifest identities and invalid limits', () => {
  assert.throws(() => audit([manifest('same', {selectedIds: []}), manifest('same', {selectedIds: []})]), /invalid_exposure_manifest_id/);
  assert.throws(() => audit([], {maxManifests: 0}), /invalid_exposure_limit/);
  assert.throws(() => auditTaskExposure({instanceId: 'not-a-task', manifests: []}), /invalid_exposure_task_id/);
});

test('a known empty layout does not hide unknown nested selections', () => {
  const result = audit([manifest('mixed', {selectedIds: [], laterSelections: [{instanceId}]})]);
  assert.equal(result.status, 'unknown');
  assert(result.omissions.some(x => x.pointer === '/laterSelections'));
});


test('conflicting row and standalone aliases cannot certify absence', () => {
  for (const metadata of [
    {rows: [{instanceId: 'example__client-43', instance_id: instanceId}]},
    {instanceId: 'example__client-43', instance_id: instanceId},
  ]) {
    const result = audit([manifest('conflict', metadata)]);
    assert.equal(result.status, 'unknown');
    assert(result.omissions.some(x => x.reason === 'conflicting-task-identities'));
  }
});

test('unknown nested row identities cannot hide behind a recognized row', () => {
  const result = audit([manifest('nested', {rows: [{instanceId: 'example__client-43', related: {instanceId}}]})]);
  assert.equal(result.status, 'unknown');
  assert(result.omissions.some(x => x.pointer === '/rows/0/related'));
});

test('hash, parse and size use the same captured manifest value', () => {
  const content = JSON.stringify({selectedIds: [instanceId]});
  let idReads = 0, contentReads = 0;
  const result = audit([{
    get id() { idReads++; return 'once'; },
    get content() { contentReads++; return contentReads === 1 ? content : '{}'; },
  }]);
  assert.equal(idReads, 1);
  assert.equal(contentReads, 1);
  assert.equal(result.status, 'recorded');
  assert.equal(result.events[0].sha256, createHash('sha256').update(content).digest('hex'));
  assert.equal(result.events[0].manifest, 'once');
});
