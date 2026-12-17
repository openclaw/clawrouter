import assert from 'node:assert/strict';
import { admitFileCreations } from './fusion-file-creations.mjs';
import { applyAnchoredEdits } from './fusion-anchored-edits.mjs';
import { hash, validateEdits } from './fusion-workloads.mjs';

export async function composeFileOperations({ task, originals, expectedDigests, sourceRevision,
  inventory, creationContract, workers, verify }) {
  assert.equal(typeof verify, 'function', 'missing_file_operation_verifier');
  const snapshot = structuredClone({ task, originals, expectedDigests, sourceRevision, inventory, creationContract, workers });
  const editPaths = snapshot.task?.editPaths, createPaths = snapshot.task?.createPaths;
  assert.ok(Array.isArray(editPaths) && Array.isArray(createPaths) && createPaths.length > 0,
    'invalid_file_operation_paths');
  const paths = [...editPaths, ...createPaths];
  assert.ok(paths.length <= 8 && new Set(paths).size === paths.length, 'invalid_file_operation_paths');
  admitFileCreations({ ...snapshot, contract: snapshot.creationContract, creations: [], edits: [] });
  assert.deepEqual([...createPaths].sort(), [...snapshot.creationContract.createPaths].sort(), 'creation_scope_mismatch');
  const editTask = { editPaths };
  validateEdits(editTask, snapshot.originals);
  assert.deepEqual(snapshot.originals.map(file => file.path).sort(), [...editPaths].sort(), 'source_file_inventory');
  assert.ok(snapshot.expectedDigests && typeof snapshot.expectedDigests === 'object' && !Array.isArray(snapshot.expectedDigests),
    'invalid_source_digests');
  assert.deepEqual(Object.keys(snapshot.expectedDigests).sort(), [...editPaths].sort(), 'source_digest_inventory');
  const inventoryByPath = new Map(snapshot.inventory.map(entry => [entry.path, entry]));
  for (const file of snapshot.originals) {
    assert.equal(hash(file.content), snapshot.expectedDigests[file.path], 'source_digest_mismatch');
    assert.equal(inventoryByPath.get(file.path)?.kind, 'file', 'source_inventory_mismatch');
    assert.equal(inventoryByPath.get(file.path)?.sha256, snapshot.expectedDigests[file.path], 'source_inventory_mismatch');
  }
  assert.ok(Array.isArray(snapshot.workers) && snapshot.workers.length === paths.length, 'invalid_worker_roster');
  const ids = new Set(), byPath = new Map();
  for (const worker of snapshot.workers) {
    assert.ok(worker && typeof worker.id === 'string' && worker.id.length > 0 && worker.id.length <= 128
      && !ids.has(worker.id), 'invalid_edit_candidate_id');
    ids.add(worker.id);
    assert.ok(paths.includes(worker.path) && !byPath.has(worker.path), 'invalid_worker_roster');
    if (worker.operations !== null) {
      const operation = worker.operations;
      assert.ok(operation && typeof operation === 'object' && !Array.isArray(operation)
        && Object.keys(operation).sort().join(',') === 'creations,edits'
        && Array.isArray(operation.edits) && Array.isArray(operation.creations), 'invalid_worker_operations');
      assert.ok(operation.edits.every(edit => edit?.path === worker.path && editPaths.includes(worker.path))
        && operation.creations.every(creation => creation?.path === worker.path && createPaths.includes(worker.path)), 'worker_scope_escape');
    }
    byPath.set(worker.path, worker);
  }
  const rejected = reason => ({ passed: false, files: null, edits: [], creations: [], contributors: [], checks: 0, reason });
  if (snapshot.workers.some(worker => worker.operations === null)) return rejected('incomplete-workers');
  for (const [index, path] of paths.entries()) {
    const operation = byPath.get(path).operations, limit = Math.floor(8 / paths.length) + Number(index < 8 % paths.length);
    if (operation.edits.length + operation.creations.length > limit) return rejected('worker-operation-limit');
  }
  const edits = paths.flatMap(path => byPath.get(path).operations.edits);
  const creations = paths.flatMap(path => byPath.get(path).operations.creations);
  if (edits.length + creations.length > 8) return rejected('operation-limit');
  const admitted = admitFileCreations({ contract: snapshot.creationContract, sourceRevision: snapshot.sourceRevision,
    inventory: snapshot.inventory, edits, creations });
  if (admitted.creations.length !== createPaths.length) return rejected('incomplete-creations');
  const edited = edits.length ? applyAnchoredEdits(editTask, snapshot.originals, snapshot.expectedDigests, edits) : snapshot.originals;
  const byFile = new Map([...edited, ...admitted.creations].map(file => [file.path, file]));
  const files = paths.map(path => byFile.get(path));
  const candidate = { files, edits, creations: admitted.creations, creationContract: snapshot.creationContract };
  const passed = await verify(structuredClone(candidate));
  assert.equal(typeof passed, 'boolean', 'invalid_file_operation_verdict');
  if (!passed) return { ...rejected('verification-failed'), checks: 1 };
  const originalsByPath = new Map(snapshot.originals.map(file => [file.path, file.content]));
  return { ...candidate, passed: true, checks: 1, reason: null, contributors: paths.filter(path =>
    createPaths.includes(path) || byFile.get(path).content !== originalsByPath.get(path)).map(path => byPath.get(path).id) };
}
