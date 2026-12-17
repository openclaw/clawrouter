import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { admitFileCreations, createFileCreationContract } from './fusion-file-creations.mjs';
import { applyAnchoredEdits } from './fusion-anchored-edits.mjs';
import { validateEdits } from './fusion-workloads.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const identity = stat => ({ dev: stat.dev.toString(), ino: stat.ino.toString() });
const sameIdentity = (stat, expected) => stat.dev.toString() === expected.dev && stat.ino.toString() === expected.ino;
const mode = stat => Number(stat.mode & 0o777n);
const exists = value => { try { return fs.lstatSync(value, { bigint: true }); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const absoluteDirectory = value => {
  assert.ok(typeof value === 'string' && path.isAbsolute(value) && path.resolve(value) === value, 'invalid_creation_workspace_root');
  const stat = fs.lstatSync(value, { bigint: true });
  assert.ok(stat.isDirectory() && !stat.isSymbolicLink() && fs.realpathSync(value) === value, 'invalid_creation_workspace_root');
  return stat;
};

function readStableFile(target) {
  const fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const before = fs.fstatSync(fd, { bigint: true });
    assert.ok(before.isFile(), 'unsupported_creation_workspace_entry');
    const bytes = fs.readFileSync(fd), after = fs.fstatSync(fd, { bigint: true });
    assert.ok(sameIdentity(after, identity(before)) && after.size === before.size
      && after.mtimeNs === before.mtimeNs && after.ctimeNs === before.ctimeNs, 'creation_workspace_source_changed');
    assert.ok(sameIdentity(fs.lstatSync(target, { bigint: true }), identity(before)), 'creation_workspace_source_changed');
    return { bytes, stat: after, sha256: hash(bytes) };
  } finally { fs.closeSync(fd); }
}

function scan(root) {
  const entries = [], identities = new Map();
  const visit = relative => {
    const target = relative ? path.join(root, relative) : root;
    const stat = fs.lstatSync(target, { bigint: true });
    assert.ok(!stat.isSymbolicLink(), 'creation_workspace_symlink');
    if (stat.isDirectory()) {
      assert.equal(fs.realpathSync(target), target, 'creation_workspace_source_changed');
      identities.set(relative, { ...identity(stat), mode: mode(stat), kind: 'directory' });
      if (relative) entries.push({ path: relative, kind: 'directory' });
      for (const name of fs.readdirSync(target).sort(compare)) visit(relative ? relative + '/' + name : name);
    } else {
      assert.ok(stat.isFile(), 'unsupported_creation_workspace_entry');
      const file = readStableFile(target);
      identities.set(relative, { ...identity(file.stat), mode: mode(file.stat), kind: 'file' });
      entries.push({ path: relative, kind: 'file', sha256: file.sha256 });
    }
  };
  visit('');
  return { entries: entries.sort((a, b) => compare(a.path, b.path)), identities };
}

export function readFileOperationInventory(root) {
  absoluteDirectory(root);
  return scan(root).entries;
}

function knownEntry(root, relative, record, owned) {
  const parts = relative.split('/').slice(0, -1);
  for (let i = 0; i <= parts.length; i++) {
    const parent = parts.slice(0, i).join('/'), expected = owned.get(parent), stat = exists(parent ? path.join(root, parent) : root);
    if (!expected || !stat?.isDirectory() || !sameIdentity(stat, expected)) return false;
  }
  const stat = exists(relative ? path.join(root, relative) : root);
  if (!stat || !sameIdentity(stat, record) || mode(stat) !== record.mode) return false;
  if (record.kind === 'directory') return stat.isDirectory() && !stat.isSymbolicLink();
  return stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n
    && stat.size === BigInt(record.size) && readStableFile(path.join(root, relative)).sha256 === record.sha256;
}

function cleanOwnedWorkspace(root, owned, parentDir, parentIdentity) {
  const removed = [], retained = new Set(), absent = [];
  try {
    const parent = absoluteDirectory(parentDir);
    if (!sameIdentity(parent, parentIdentity)) throw new Error('workspace_parent_changed');
  } catch {
    return Object.freeze({ complete: false, removed: Object.freeze([]), retained: Object.freeze(['.']), absent: Object.freeze([]) });
  }
  const rootStat = exists(root), rootRecord = owned.get('');
  if (!rootStat) return Object.freeze({ complete: true, removed: Object.freeze([]), retained: Object.freeze([]), absent: Object.freeze(['.']) });
  if (!rootStat.isDirectory() || !sameIdentity(rootStat, rootRecord)) {
    return Object.freeze({ complete: false, removed: Object.freeze([]), retained: Object.freeze(['.']), absent: Object.freeze([]) });
  }
  const inspect = relative => {
    for (const name of fs.readdirSync(relative ? path.join(root, relative) : root)) {
      const child = relative ? relative + '/' + name : name, record = owned.get(child);
      if (!record) { retained.add(child); continue; }
      if (!knownEntry(root, child, record, owned)) { retained.add(child); continue; }
      if (record.kind === 'directory') inspect(child);
    }
  };
  try { inspect(''); } catch { retained.add('.'); }
  const entries = [...owned.entries()].filter(([relative]) => relative).sort(([a], [b]) => b.split('/').length - a.split('/').length || compare(b, a));
  for (const [relative, record] of entries) {
    try {
      if (!exists(path.join(root, relative))) { absent.push(relative); continue; }
      if (!knownEntry(root, relative, record, owned)) { retained.add(relative); continue; }
      if (record.kind === 'directory') fs.rmdirSync(path.join(root, relative));
      else fs.unlinkSync(path.join(root, relative));
      removed.push(relative);
    } catch { retained.add(relative); }
  }
  try {
    if (knownEntry(root, '', rootRecord, owned)) fs.rmdirSync(root);
    else retained.add('.');
  } catch { retained.add('.'); }
  return Object.freeze({ complete: !exists(root), removed: Object.freeze(removed),
    retained: Object.freeze([...retained].sort(compare)), absent: Object.freeze(absent) });
}

function writeOwnedFile(root, relative, bytes, targetMode, owned) {
  const target = path.join(root, relative);
  const fd = fs.openSync(target, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
  try {
    const initialStat = fs.fstatSync(fd, { bigint: true });
    const record = { ...identity(initialStat), kind: 'file', mode: mode(initialStat), size: 0, sha256: hash(Buffer.alloc(0)) };
    owned.set(relative, record);
    fs.fchmodSync(fd, 0o600); record.mode = 0o600;
    const progress = createHash('sha256');
    for (let offset = 0; offset < bytes.length;) {
      const count = fs.writeSync(fd, bytes, offset, bytes.length - offset, offset);
      assert.ok(count > 0, 'creation_workspace_write_failed');
      progress.update(bytes.subarray(offset, offset + count)); offset += count;
      record.size = offset; record.sha256 = progress.copy().digest('hex');
    }
    fs.fchmodSync(fd, targetMode); record.mode = targetMode;
  } finally { fs.closeSync(fd); }
}

export function createFileOperationWorkspace(input) {
  const snapshot = structuredClone(input);
  const { parentDir, sourceRoot, sourceRevision, inventory, task, candidate } = snapshot;
  const sourceStat = absoluteDirectory(sourceRoot), parentStat = absoluteDirectory(parentDir);
  assert.ok(parentDir !== sourceRoot && !parentDir.startsWith(sourceRoot + path.sep), 'creation_workspace_parent_inside_source');
  assert.ok(Array.isArray(task?.editPaths) && Array.isArray(task?.createPaths)
    && task.editPaths.length + task.createPaths.length <= 8
    && new Set([...task.editPaths, ...task.createPaths]).size === task.editPaths.length + task.createPaths.length,
    'invalid_creation_workspace_scope');
  const { edits, creations, creationContract, files } = candidate;
  assert.deepEqual([...task.createPaths].sort(compare), [...creationContract.createPaths].sort(compare), 'creation_scope_mismatch');
  const admitted = admitFileCreations({ contract: creationContract, sourceRevision, inventory, creations, edits });
  assert.equal(admitted.creations.length, task.createPaths.length, 'incomplete_workspace_creations');
  assert.ok(task.editPaths.every(relative => inventory.some(entry => entry.path === relative && entry.kind === 'file')),
    'invalid_workspace_edit_path');
  const before = scan(sourceRoot);
  assert.deepEqual(createFileCreationContract({ sourceRevision, inventory: before.entries, createPaths: task.createPaths }), creationContract,
    'creation_workspace_inventory_mismatch');
  const originals = task.editPaths.map(relative => {
    const { bytes } = readStableFile(path.join(sourceRoot, relative)), content = bytes.toString('utf8');
    assert.ok(Buffer.from(content).equals(bytes), 'invalid_workspace_edit_encoding');
    return { path: relative, content };
  });
  const digests = Object.fromEntries(originals.map(file => [file.path, hash(file.content)]));
  const expected = edits.length ? applyAnchoredEdits({ editPaths: task.editPaths }, originals, digests, edits) : originals;
  assert.ok(expected.every(file => Buffer.from(file.content).toString('utf8') === file.content), 'invalid_workspace_edit_encoding');
  const expectedFiles = [...expected, ...admitted.creations].sort((a, b) => compare(a.path, b.path));
  validateEdits({ editPaths: [...task.editPaths, ...task.createPaths] }, files);
  assert.deepEqual([...files].sort((a, b) => compare(a.path, b.path)), expectedFiles, 'creation_workspace_candidate_mismatch');
  assert.ok(sameIdentity(fs.lstatSync(sourceRoot, { bigint: true }), identity(sourceStat))
    && sameIdentity(fs.lstatSync(parentDir, { bigint: true }), identity(parentStat)), 'creation_workspace_source_changed');
  const root = fs.mkdtempSync(path.join(parentDir, 'fusion-files-'));
  const rootStat = fs.lstatSync(root, { bigint: true });
  const rootRecord = { ...identity(rootStat), kind: 'directory', mode: mode(rootStat) };
  const owned = new Map([['', rootRecord]]);
  try {
    fs.chmodSync(root, 0o700); rootRecord.mode = 0o700;
    for (const entry of before.entries.filter(entry => entry.kind === 'directory').sort((a, b) => a.path.split('/').length - b.path.split('/').length || compare(a.path, b.path))) {
      fs.mkdirSync(path.join(root, entry.path), { mode: 0o700 });
      const directory = fs.lstatSync(path.join(root, entry.path), { bigint: true });
      const record = { ...identity(directory), kind: 'directory', mode: mode(directory) };
      owned.set(entry.path, record);
      fs.chmodSync(path.join(root, entry.path), 0o700); record.mode = 0o700;
    }
    for (const entry of before.entries.filter(entry => entry.kind === 'file')) {
      const file = readStableFile(path.join(sourceRoot, entry.path));
      assert.ok(sameIdentity(file.stat, before.identities.get(entry.path)) && file.sha256 === entry.sha256, 'creation_workspace_source_changed');
      writeOwnedFile(root, entry.path, file.bytes, mode(file.stat), owned);
    }
    for (const creation of admitted.creations) writeOwnedFile(root, creation.path, Buffer.from(creation.content), 0o600, owned);
    for (const file of expected) {
      const record = owned.get(file.path);
      if (record.sha256 === hash(file.content)) continue;
      assert.ok(knownEntry(root, file.path, record, owned), 'creation_workspace_copy_changed');
      fs.unlinkSync(path.join(root, file.path));
      writeOwnedFile(root, file.path, Buffer.from(file.content), record.mode, owned);
    }
    const afterSource = scan(sourceRoot);
    assert.deepEqual(afterSource.entries, before.entries, 'creation_workspace_source_changed');
    for (const [relative, record] of before.identities) assert.deepEqual(afterSource.identities.get(relative), record, 'creation_workspace_source_changed');
    const materialized = before.entries.map(entry => entry.kind === 'file' && expected.some(file => file.path === entry.path)
      ? { ...entry, sha256: hash(expected.find(file => file.path === entry.path).content) } : entry)
      .concat(admitted.creations.map(file => ({ path: file.path, kind: 'file', sha256: hash(file.content) }))).sort((a, b) => compare(a.path, b.path));
    assert.deepEqual(scan(root).entries, materialized, 'creation_workspace_copy_changed');
    let closed;
    return Object.freeze({ path: root, receipt: Object.freeze({ sourceRevision, contractSha256: creationContract.sha256,
      inventorySha256: creationContract.inventorySha256, materializedSha256: hash(JSON.stringify(materialized)),
      createdPaths: Object.freeze(admitted.creations.map(file => file.path)), editedPaths: Object.freeze(expected.filter(file =>
        originals.find(original => original.path === file.path).content !== file.content).map(file => file.path)) }),
      close: () => closed ??= cleanOwnedWorkspace(root, owned, parentDir, identity(parentStat)) });
  } catch (error) {
    const cleanup = cleanOwnedWorkspace(root, owned, parentDir, identity(parentStat));
    const failure = new Error('file_operation_materialization_failed');
    failure.code = 'FILE_OPERATION_MATERIALIZATION_FAILED';
    failure.reason = typeof error.code === 'string' ? error.code : 'VALIDATION_FAILED';
    failure.cleanup = Object.freeze({ ...cleanup, path: root });
    throw failure;
  }
}
