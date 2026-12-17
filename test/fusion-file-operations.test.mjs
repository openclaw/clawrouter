import assert from 'node:assert/strict';
import test from 'node:test';
import { composeFileOperations } from '../scripts/fusion-file-operations.mjs';
import { createFileCreationContract } from '../scripts/fusion-file-creations.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

function setup() {
  const sourceRevision = 'a'.repeat(40), inventory = [{ path: 'src', kind: 'directory' },
    { path: 'src/old.js', kind: 'file', sha256: hash('old') }];
  const task = { editPaths: ['src/old.js'], createPaths: ['src/new.js'] };
  return { task, sourceRevision, inventory, creationContract: createFileCreationContract({ sourceRevision, inventory, createPaths: task.createPaths }),
    originals: [{ path: 'src/old.js', content: 'old' }], expectedDigests: { 'src/old.js': hash('old') },
    workers: [{ id: 'edit', path: 'src/old.js', operations: { edits: [{ path: 'src/old.js', startLine: 1, search: 'old', replace: 'fixed' }], creations: [] } },
      { id: 'create', path: 'src/new.js', operations: { edits: [], creations: [{ path: 'src/new.js', content: 'new' }] } }],
    verify: async candidate => candidate.files[0].content === 'fixed' && candidate.files[1].content === 'new' };
}

test('mixed composition verifies a complete edit and absent-file creation transaction', async () => {
  const state = setup(); let checked;
  const result = await composeFileOperations({ ...state, verify: async candidate => { checked = candidate; return true; } });
  assert.equal(result.passed, true); assert.equal(result.checks, 1);
  assert.deepEqual(result.files, [{ path: 'src/old.js', content: 'fixed' }, { path: 'src/new.js', content: 'new' }]);
  assert.deepEqual(result.contributors, ['edit', 'create']);
  assert.deepEqual(checked.creations, [{ path: 'src/new.js', content: 'new' }]);
  assert.equal(checked.creationContract.sha256, state.creationContract.sha256);
});

test('creation-only tasks do not invent empty original files', async () => {
  const state = setup(); state.task.editPaths = []; state.originals = []; state.expectedDigests = {}; state.workers.shift();
  const result = await composeFileOperations({ ...state, verify: async candidate => candidate.files.length === 1 });
  assert.equal(result.passed, true); assert.deepEqual(result.contributors, ['create']);
});

test('an empty new file contributes while an unchanged existing file does not', async () => {
  const state = setup(); state.workers[0].operations.edits = []; state.workers[1].operations.creations[0].content = '';
  const result = await composeFileOperations({ ...state, verify: async () => true });
  assert.deepEqual(result.contributors, ['create']); assert.equal(result.files[1].content, '');
});

test('missing workers and missing creations cannot reach verification', async () => {
  for (const incomplete of [null, { edits: [], creations: [] }]) {
    const state = setup(); state.workers[1].operations = incomplete;
    const result = await composeFileOperations({ ...state, verify: () => assert.fail('must not verify') });
    assert.equal(result.passed, false); assert.equal(result.checks, 0);
    assert.equal(result.reason, incomplete === null ? 'incomplete-workers' : 'incomplete-creations');
  }
});

test('worker ownership rejects cross-file operations and mixed operation kinds', async () => {
  for (const type of ['cross-edit', 'wrong-kind', 'duplicate-id', 'duplicate-path']) {
    const state = setup();
    if (type === 'cross-edit') state.workers[1].operations = state.workers[0].operations;
    if (type === 'wrong-kind') state.workers[0].operations = { edits: [], creations: [{ path: 'src/old.js', content: 'x' }] };
    if (type === 'duplicate-id') state.workers[1].id = state.workers[0].id;
    if (type === 'duplicate-path') state.workers[1].path = state.workers[0].path;
    await assert.rejects(composeFileOperations({ ...state, verify: () => assert.fail('must not verify') }), /worker_scope_escape|invalid_edit_candidate_id|invalid_worker_roster/);
  }
});

test('both editable content and creation scope remain bound to the inventory', async () => {
  const mismatch = setup(); mismatch.originals[0].content = 'changed'; mismatch.expectedDigests['src/old.js'] = hash('changed');
  await assert.rejects(composeFileOperations(mismatch), /source_inventory_mismatch/);
  const scope = setup(); scope.task.createPaths = ['src/other.js'];
  await assert.rejects(composeFileOperations(scope), /creation_scope_mismatch/);
});

test('worker quota and combined payload prevent an oversized transaction', async () => {
  const quota = setup(); quota.workers[0].operations.edits = Array(5).fill(quota.workers[0].operations.edits[0]);
  assert.equal((await composeFileOperations(quota)).reason, 'worker-operation-limit');
  const payload = setup(); payload.workers[0].operations.edits[0].search = '\\'.repeat(16000); payload.workers[0].operations.edits[0].replace = '\\'.repeat(16000);
  await assert.rejects(composeFileOperations(payload), /creation_payload_limit/);
});

test('a rejected verification returns no accepted files', async () => {
  const result = await composeFileOperations({ ...setup(), verify: async () => false });
  assert.equal(result.passed, false); assert.equal(result.files, null); assert.equal(result.checks, 1);
  await assert.rejects(composeFileOperations({ ...setup(), verify: async () => ({ passed: true }) }), /invalid_file_operation_verdict/);
});

test('verification cannot mutate the returned candidate or original inputs', async () => {
  const state = setup();
  const result = await composeFileOperations({ ...state, verify: async candidate => {
    candidate.files[0].content = 'mutated'; candidate.creationContract.createPaths.push('src/evil.js');
    state.workers[1].operations.creations[0].content = 'late'; return true;
  } });
  assert.equal(result.files[0].content, 'fixed'); assert.equal(result.files[1].content, 'new');
  assert.deepEqual(result.creationContract.createPaths, ['src/new.js']);
});

test('eight creation workers compose in task order regardless of arrival order', async () => {
  const sourceRevision = 'a'.repeat(40), inventory = [], createPaths = Array.from({ length: 8 }, (_, i) => `new-${i}.js`);
  const result = await composeFileOperations({ task: { editPaths: [], createPaths }, sourceRevision, inventory,
    creationContract: createFileCreationContract({ sourceRevision, inventory, createPaths }), originals: [], expectedDigests: {},
    workers: createPaths.map((path, i) => ({ id: `worker-${i}`, path, operations: { edits: [], creations: [{ path, content: `${i}` }] } })).reverse(),
    verify: async candidate => candidate.files.length === 8 });
  assert.equal(result.passed, true); assert.deepEqual(result.files.map(file => file.path), createPaths);
  assert.deepEqual(result.contributors, createPaths.map((_, i) => `worker-${i}`));
});
