import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const taskId = value => typeof value === 'string' && /^[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+-[1-9][0-9]*$/.test(value);
const pointerPart = value => String(value).replaceAll('~', '~0').replaceAll('/', '~1');
const hash = value => createHash('sha256').update(value).digest('hex');

/** Inspect explicitly supplied metadata only. Never open datasets, patches or model outputs. */
export function auditTaskExposure({instanceId, manifests, inventoryComplete = false,
  maxManifests = 1024, maxManifestBytes = 1024 * 1024} = {}) {
  assert.ok(taskId(instanceId), 'invalid_exposure_task_id');
  assert.ok(Array.isArray(manifests), 'invalid_exposure_manifests');
  assert.equal(typeof inventoryComplete, 'boolean', 'invalid_exposure_inventory');
  assert.ok(Number.isSafeInteger(maxManifests) && maxManifests > 0 && maxManifests <= 10000,
    'invalid_exposure_limit');
  assert.ok(Number.isSafeInteger(maxManifestBytes) && maxManifestBytes > 0 && maxManifestBytes <= 16 * 1024 * 1024,
    'invalid_exposure_limit');
  const events = [], omissions = [], documents = [], ids = new Set();
  if (!inventoryComplete) omissions.push({reason: 'inventory-incomplete'});
  if (manifests.length > maxManifests) omissions.push({reason: 'manifest-limit'});
  for (const manifest of manifests.slice(0, maxManifests)) {
    assert.ok(record(manifest), 'invalid_exposure_manifest_id');
    const {id, content} = manifest;
    assert.ok(typeof id === 'string' && id.length > 0 && id.length <= 512 && !ids.has(id),
      'invalid_exposure_manifest_id');
    ids.add(id);
    if (typeof content !== 'string') {
      omissions.push({manifest: id, reason: 'manifest-unavailable'});
      continue;
    }
    if (Buffer.byteLength(content) > maxManifestBytes) {
      omissions.push({manifest: id, reason: 'manifest-byte-limit'});
      continue;
    }
    const sha256 = hash(content);
    documents.push({id: id, sha256});
    let metadata;
    try { metadata = JSON.parse(content); }
    catch { omissions.push({manifest: id, reason: 'invalid-metadata-json'}); continue; }
    if (!record(metadata)) {
      omissions.push({manifest: id, reason: 'unknown-metadata-schema'});
      continue;
    }
    const identityFields = new Set(['selectedIds', 'selected', 'rows', 'excludedIds', 'excludedTaskIds',
      'attemptedIds', 'bodyInspectedIds', 'patchInspectedIds', 'instanceId', 'instance_id', 'contracts']);
    // Unknown structured fields could contain another selection layout. Keep
    // positive matches, but do not certify absence by silently ignoring them.
    for (const [key, value] of Object.entries(metadata)) {
      if (!identityFields.has(key) && (record(value) || Array.isArray(value) || taskId(value))) {
        omissions.push({manifest: id, reason: 'unrecognized-metadata-structure', pointer: `/${pointerPart(key)}`});
      }
    }
    let recognized = false;
    const add = (candidateId, event, pointer, reason) => {
      if (!taskId(candidateId)) { omissions.push({manifest: id, reason: 'invalid-task-record', pointer}); return; }
      if (candidateId === instanceId) events.push({instanceId: candidateId, event, manifest: id, sha256, pointer,
        ...(typeof reason === 'string' ? {reason} : {})});
    };
    const array = (key, event) => {
      if (!Object.hasOwn(metadata, key)) return;
      recognized = true;
      if (!Array.isArray(metadata[key])) {
        omissions.push({manifest: id, reason: 'invalid-task-list', pointer: `/${key}`}); return;
      }
      metadata[key].forEach((item, index) => {
        const pointer = `/${key}/${index}`;
        if (typeof item === 'string') add(item, event, pointer);
        else if (record(item)) {
          if (Object.hasOwn(item, 'instanceId') && Object.hasOwn(item, 'instance_id')
            && item.instanceId !== item.instance_id) {
            omissions.push({manifest: id, reason: 'conflicting-task-identities', pointer});
            return;
          }
          for (const [key, value] of Object.entries(item)) {
            if (!['instanceId', 'instance_id', 'reason'].includes(key)
              && (record(value) || Array.isArray(value) || taskId(value))) {
              omissions.push({manifest: id, reason: 'unrecognized-metadata-structure', pointer: `${pointer}/${pointerPart(key)}`});
            }
          }
          const identity = Object.hasOwn(item, 'instanceId') ? 'instanceId' : 'instance_id';
          add(item[identity], event, `${pointer}/${identity}`, item.reason);
        } else add(null, event, pointer);
      });
    };
    for (const key of ['selectedIds', 'selected', 'rows']) array(key, 'selected');
    for (const key of ['excludedIds', 'excludedTaskIds']) array(key, 'excluded');
    array('attemptedIds', 'model-attempted');
    array('bodyInspectedIds', 'body-inspected');
    array('patchInspectedIds', 'patch-inspected');
    if (Object.hasOwn(metadata, 'instanceId') && Object.hasOwn(metadata, 'instance_id')
      && metadata.instanceId !== metadata.instance_id) {
      recognized = true;
      omissions.push({manifest: id, reason: 'conflicting-task-identities', pointer: ''});
    } else for (const key of ['instanceId', 'instance_id']) {
      if (Object.hasOwn(metadata, key)) { recognized = true; add(metadata[key], 'selected', `/${key}`); }
    }
    if (Object.hasOwn(metadata, 'contracts')) {
      recognized = true;
      if (record(metadata.contracts)) {
        for (const key of Object.keys(metadata.contracts)) add(key, 'contract-recorded', `/contracts/${pointerPart(key)}`);
      } else omissions.push({manifest: id, reason: 'invalid-contract-map', pointer: '/contracts'});
    }
    if (!recognized) omissions.push({manifest: id, reason: 'unknown-metadata-schema'});
  }
  // A positive historical match remains useful even when the supplied inventory
  // is incomplete. Absence only describes this caller-declared metadata scope.
  const complete = omissions.length === 0;
  return {schema: 'fusion-task-exposure.v1', instanceId,
    status: events.length ? 'recorded' : complete ? 'unseen-in-supplied-inventory' : 'unknown',
    inventoryComplete: complete, events, documents, omissions};
}
