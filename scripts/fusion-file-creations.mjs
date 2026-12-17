import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, expected) => object(value)
  && Object.keys(value).sort().join(',') === expected.slice().sort().join(',');
const pathValid = value => typeof value === 'string' && value.length > 0
  && Buffer.byteLength(value) <= 512 && Buffer.from(value).toString('utf8') === value
  && !/^[A-Za-z]:/.test(value) && !/[\\\0\r\n]/.test(value)
  && value.split('/').every(part => part && part !== '.' && part !== '..');
const parents = path => path.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/'));
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function normalizeInventory(inventory) {
  assert.ok(Array.isArray(inventory), 'invalid_creation_inventory');
  const byPath = new Map();
  for (const entry of inventory) {
    assert.ok(object(entry) && pathValid(entry.path)
      && ['file', 'directory', 'symlink'].includes(entry.kind), 'invalid_creation_inventory');
    assert.ok(keys(entry, entry.kind === 'directory' ? ['path', 'kind'] : ['path', 'kind', 'sha256'])
      && (entry.kind === 'directory' || digest(entry.sha256)), 'invalid_creation_inventory');
    assert.ok(!byPath.has(entry.path), 'duplicate_creation_inventory_path');
    byPath.set(entry.path, entry);
  }
  for (const entry of inventory) {
    assert.ok(parents(entry.path).every(path => byPath.get(path)?.kind === 'directory'),
      'invalid_creation_inventory_parent');
  }
  return [...byPath.values()].sort((a, b) => compare(a.path, b.path)).map(entry => entry.kind === 'directory'
    ? { path: entry.path, kind: entry.kind } : { path: entry.path, kind: entry.kind, sha256: entry.sha256 });
}

function contractFor({ sourceRevision, inventory, createPaths }) {
  assert.ok(typeof sourceRevision === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sourceRevision),
    'invalid_creation_revision');
  const normalized = normalizeInventory(inventory), byPath = new Map(normalized.map(entry => [entry.path, entry]));
  assert.ok(Array.isArray(createPaths) && createPaths.length > 0 && createPaths.length <= 8
    && createPaths.every(pathValid) && new Set(createPaths).size === createPaths.length, 'invalid_creation_paths');
  const paths = [...createPaths].sort(compare);
  for (const path of paths) {
    assert.ok(!byPath.has(path), 'creation_target_exists');
    assert.ok(parents(path).every(parent => byPath.get(parent)?.kind === 'directory'), 'creation_parent_not_directory');
    assert.ok(!paths.some(other => other !== path && other.startsWith(path + '/')), 'overlapping_creation_paths');
  }
  const body = { version: 1, sourceRevision, inventorySha256: hash(normalized), createPaths: paths };
  return { ...body, sha256: hash(body) };
}

export function createFileCreationContract(input) {
  const value = contractFor(structuredClone(input));
  Object.freeze(value.createPaths);
  return Object.freeze(value);
}

export function admitFileCreations({ contract, sourceRevision, inventory, creations, edits = [], maxOperations = 8 }) {
  const snapshot = structuredClone({ contract, sourceRevision, inventory, creations, edits, maxOperations });
  assert.ok(keys(snapshot.contract, ['version', 'sourceRevision', 'inventorySha256', 'createPaths', 'sha256']),
    'invalid_creation_contract');
  const expected = contractFor({ sourceRevision: snapshot.sourceRevision, inventory: snapshot.inventory,
    createPaths: snapshot.contract.createPaths });
  assert.deepEqual(snapshot.contract, expected, 'creation_contract_mismatch');
  assert.ok(Number.isSafeInteger(snapshot.maxOperations) && snapshot.maxOperations >= 1 && snapshot.maxOperations <= 8,
    'invalid_creation_operation_limit');
  assert.ok(Array.isArray(snapshot.creations) && Array.isArray(snapshot.edits), 'invalid_creation_operations');
  assert.ok(snapshot.creations.length + snapshot.edits.length <= snapshot.maxOperations, 'creation_operation_limit');
  const entries = new Map(snapshot.inventory.map(entry => [entry.path, entry])), seen = new Set();
  for (const edit of snapshot.edits) {
    assert.ok(object(edit) && pathValid(edit.path) && entries.get(edit.path)?.kind === 'file', 'invalid_creation_edit_path');
  }
  for (const creation of snapshot.creations) {
    assert.ok(keys(creation, ['path', 'content']) && snapshot.contract.createPaths.includes(creation.path),
      'undeclared_file_creation');
    assert.ok(!seen.has(creation.path) && !snapshot.edits.some(edit => edit.path === creation.path),
      'duplicate_file_creation');
    seen.add(creation.path);
    assert.ok(typeof creation.content === 'string' && Buffer.from(creation.content).toString('utf8') === creation.content
      && Buffer.byteLength(creation.content) <= 16000, 'invalid_creation_content');
  }
  const payloadBytes = Buffer.byteLength(JSON.stringify({ edits: snapshot.edits, creations: snapshot.creations }));
  assert.ok(payloadBytes <= 48000, 'creation_payload_limit');
  const admitted = snapshot.creations.sort((a, b) => compare(a.path, b.path)).map(creation => Object.freeze(creation));
  return Object.freeze({ contractSha256: expected.sha256, creations: Object.freeze(admitted),
    operationCount: admitted.length + snapshot.edits.length, payloadBytes });
}
