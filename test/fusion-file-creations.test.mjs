import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createFileCreationContract, admitFileCreations } from '../scripts/fusion-file-creations.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const sourceRevision = 'a'.repeat(40);
const inventory = [{ path: 'src', kind: 'directory' }, { path: 'src/old.js', kind: 'file', sha256: sha('old') }];
const config = (createPaths = ['src/new.js']) => ({ sourceRevision, inventory, createPaths });
const admit = (changes = {}) => {
  const input = config();
  return admitFileCreations({ ...input, contract: createFileCreationContract(input),
    creations: [{ path: 'src/new.js', content: 'new\n' }], ...changes });
};

test('creation contract binds the revision, complete inventory and allowed paths', () => {
  const input = config(['src/z.js', 'src/a.js']), contract = createFileCreationContract(input);
  assert.deepEqual(contract.createPaths, ['src/a.js', 'src/z.js']);
  assert.equal(contract.sha256, createFileCreationContract({ ...input, inventory: [...inventory].reverse(),
    createPaths: [...input.createPaths].reverse() }).sha256);
  assert.equal(Object.isFrozen(contract), true); assert.equal(Object.isFrozen(contract.createPaths), true);
  input.createPaths.push('src/late.js');
  assert.equal(contract.createPaths.includes('src/late.js'), false);
  assert.notEqual(contract.sha256, createFileCreationContract({ ...config(), sourceRevision: 'b'.repeat(40) }).sha256);
});

test('an existing empty file is not an absent creation target', () => {
  assert.throws(() => createFileCreationContract({ ...config(),
    inventory: [...inventory, { path: 'src/new.js', kind: 'file', sha256: sha('') }] }), /creation_target_exists/);
  assert.equal(admit({ creations: [{ path: 'src/new.js', content: '' }] }).creations[0].content, '');
});

test('existing directories and symlinks cannot become files', () => {
  for (const entry of [{ path: 'src/new.js', kind: 'directory' }, { path: 'src/new.js', kind: 'symlink', sha256: sha('target') }]) {
    assert.throws(() => createFileCreationContract({ ...config(), inventory: [...inventory, entry] }), /creation_target_exists/);
  }
});

test('creation requires existing directory ancestors', () => {
  for (const kind of ['file', 'symlink']) {
    assert.throws(() => createFileCreationContract({ sourceRevision, inventory: [{ path: 'src', kind, sha256: sha('x') }],
      createPaths: ['src/new.js'] }), /creation_parent_not_directory/);
  }
  assert.throws(() => createFileCreationContract({ sourceRevision, inventory: [], createPaths: ['src/new.js'] }), /creation_parent_not_directory/);
  assert.equal(createFileCreationContract({ sourceRevision, inventory: [], createPaths: ['new.js'] }).createPaths[0], 'new.js');
});

test('inventory rejects duplicate paths, inconsistent parents and invalid entry hashes', () => {
  for (const entries of [[...inventory, inventory[1]], [inventory[1]], [{ path: 'src', kind: 'file', sha256: 'bad' }],
    [{ path: 'src', kind: 'directory', sha256: sha('') }], [{ path: 'src', kind: 'symlink', sha256: sha('x') }, inventory[1]]]) {
    assert.throws(() => createFileCreationContract({ ...config(), inventory: entries }), /creation_inventory/);
  }
});

test('creation paths reject duplicates, invalid separators and path overlap', () => {
  for (const paths of [[], ['src/new.js', 'src/new.js'], ['/tmp/new.js'], ['../new.js'], ['src//new.js'], ['src/./new.js'],
    ['C:/new.js'], ['src\\new.js'], ['src/new\n.js'], ['src/\ud800.js']]) {
    assert.throws(() => createFileCreationContract(config(paths)), /invalid_creation_paths/);
  }
  assert.throws(() => createFileCreationContract(config(['src/new', 'src/new/file.js'])), /creation_parent_not_directory|overlapping_creation_paths/);
});

test('admission rechecks inventory, revision and contract integrity', () => {
  const contract = createFileCreationContract(config());
  assert.throws(() => admit({ contract, sourceRevision: 'b'.repeat(40) }), /creation_contract_mismatch/);
  assert.throws(() => admit({ contract, inventory: [inventory[0], { ...inventory[1], sha256: sha('changed') }] }), /creation_contract_mismatch/);
  assert.throws(() => admit({ contract: { ...contract, sha256: 'b'.repeat(64) } }), /creation_contract_mismatch/);
  assert.throws(() => admit({ contract: { ...contract, createPaths: ['src/other.js'] } }), /creation_contract_mismatch/);
  assert.throws(() => admit({ contract, inventory: [...inventory, { path: 'src/new.js', kind: 'file', sha256: sha('') }] }), /creation_target_exists/);
});

test('admission limits creations to declared paths and exact fields', () => {
  for (const creations of [[{ path: 'src/other.js', content: '' }], [{ path: 'src/new.js', content: '', mode: 0o755 }],
    [{ path: 'src/new.js', content: '' }, { path: 'src/new.js', content: 'again' }]]) {
    assert.throws(() => admit({ creations }), /undeclared_file_creation|duplicate_file_creation/);
  }
  assert.deepEqual(admit({ creations: [] }).creations, []);
});

test('creation content preserves text bytes and uses a UTF-8 size limit', () => {
  const content = 'line\r\nfox 🦊\n';
  assert.equal(admit({ creations: [{ path: 'src/new.js', content }] }).creations[0].content, content);
  assert.equal(admit({ creations: [{ path: 'src/new.js', content: 'é'.repeat(8000) }] }).creations[0].content.length, 8000);
  for (const content of ['é'.repeat(8001), '\ud800', null]) {
    assert.throws(() => admit({ creations: [{ path: 'src/new.js', content }] }), /invalid_creation_content/);
  }
});

test('creations and existing edits share the operation limit', () => {
  const edit = { path: 'src/old.js', startLine: 1, search: 'old', replace: 'fixed' };
  const result = admit({ edits: [edit, edit], maxOperations: 3 });
  assert.equal(result.operationCount, 3);
  assert.throws(() => admit({ edits: Array(8).fill(edit) }), /creation_operation_limit/);
  assert.throws(() => admit({ edits: [edit], maxOperations: 1 }), /creation_operation_limit/);
  for (const maxOperations of [0, 9, 1.5, '8']) assert.throws(() => admit({ maxOperations }), /invalid_creation_operation_limit/);
});

test('the complete serialized edit and creation payload shares one byte limit', () => {
  const edit = { path: 'src/old.js', startLine: 1, search: 'x'.repeat(16000), replace: 'y'.repeat(16000) };
  assert.throws(() => admit({ edits: [edit], creations: [{ path: 'src/new.js', content: 'z'.repeat(16000) }] }), /creation_payload_limit/);
  const content = '\\'.repeat(16000);
  assert.throws(() => admit({ edits: [{ ...edit, search: '', replace: '\\'.repeat(8000) }], creations: [{ path: 'src/new.js', content }] }), /creation_payload_limit/);
});

test('admitted operations are detached from caller mutations and frozen', () => {
  const creations = [{ path: 'src/new.js', content: 'new' }], result = admit({ creations });
  creations[0].content = 'changed';
  assert.equal(result.creations[0].content, 'new');
  assert.equal(Object.isFrozen(result), true); assert.equal(Object.isFrozen(result.creations), true);
  assert.equal(Object.isFrozen(result.creations[0]), true);
  assert.throws(() => admit({ edits: [{ path: 'src/new.js' }] }), /invalid_creation_edit_path/);
});

test('source and creation getters are captured once before validation', () => {
  let inventoryReads = 0, contentReads = 0;
  const entries = [inventory[0], { path: 'src/old.js', kind: 'file', get sha256() { inventoryReads++; return sha('old'); } }];
  const contract = createFileCreationContract({ ...config(), inventory: entries });
  assert.equal(inventoryReads, 1);
  const result = admitFileCreations({ contract, sourceRevision, inventory: entries,
    creations: [{ path: 'src/new.js', get content() { contentReads++; return 'new'; } }] });
  assert.equal(inventoryReads, 2); assert.equal(contentReads, 1);
  assert.equal(result.creations[0].content, 'new');
});
