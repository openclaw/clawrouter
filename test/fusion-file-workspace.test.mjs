import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileOperationWorkspace, readFileOperationInventory } from '../scripts/fusion-file-workspace.mjs';
import { createFileCreationContract } from '../scripts/fusion-file-creations.mjs';
import { composeFileOperations } from '../scripts/fusion-file-operations.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

function setup(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-workspace-test-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const sourceRoot = path.join(base, 'source'), parentDir = path.join(base, 'candidates');
  fs.mkdirSync(sourceRoot); fs.mkdirSync(parentDir); fs.mkdirSync(path.join(sourceRoot, 'src'));
  fs.writeFileSync(path.join(sourceRoot, 'src/old.js'), 'old\n', { mode: 0o755 });
  fs.writeFileSync(path.join(sourceRoot, 'binary'), Buffer.from([0xff, 0x00]));
  const inventory = readFileOperationInventory(sourceRoot), sourceRevision = 'a'.repeat(40);
  const task = { editPaths: ['src/old.js'], createPaths: ['src/new.js'] };
  const edits = [{ path: 'src/old.js', startLine: 1, search: 'old', replace: 'fixed' }];
  const creations = [{ path: 'src/new.js', content: 'new\r\n🦊\r\n' }];
  const candidate = { edits, creations, files: [{ path: 'src/old.js', content: 'fixed\n' }, ...creations],
    creationContract: createFileCreationContract({ sourceRevision, inventory, createPaths: task.createPaths }) };
  return { parentDir, sourceRoot, sourceRevision, inventory, task, candidate };
}

function patch(t, name, replace) {
  const original = fs[name]; fs[name] = replace(original); t.after(() => { fs[name] = original; });
}

function failure(run) {
  let caught;
  assert.throws(run, error => { caught = error; return error.code === 'FILE_OPERATION_MATERIALIZATION_FAILED'; });
  return caught;
}

test('materializes a complete mixed transaction and closes it without changing source', t => {
  const input = setup(t), before = readFileOperationInventory(input.sourceRoot);
  const workspace = createFileOperationWorkspace(input);
  assert.equal(fs.readFileSync(path.join(workspace.path, 'src/old.js'), 'utf8'), 'fixed\n');
  assert.equal(fs.readFileSync(path.join(workspace.path, 'src/new.js'), 'utf8'), 'new\r\n🦊\r\n');
  assert.equal(fs.statSync(path.join(workspace.path, 'src/old.js')).mode & 0o777, 0o755);
  assert.deepEqual(fs.readFileSync(path.join(workspace.path, 'binary')), Buffer.from([0xff, 0x00]));
  assert.deepEqual(workspace.receipt.createdPaths, ['src/new.js']);
  assert.deepEqual(workspace.receipt.editedPaths, ['src/old.js']);
  assert.deepEqual(readFileOperationInventory(input.sourceRoot), before);
  assert.equal(workspace.close().complete, true);
  assert.equal(workspace.close(), workspace.close());
  assert.deepEqual(fs.readdirSync(input.parentDir), []);
});

test('composition verifier can materialize the exact candidate', async t => {
  const input = setup(t);
  const result = await composeFileOperations({ ...input, creationContract: input.candidate.creationContract,
    originals: [{ path: 'src/old.js', content: 'old\n' }], expectedDigests: { 'src/old.js': hash('old\n') },
    workers: [{ id: 'edit', path: 'src/old.js', operations: { edits: input.candidate.edits, creations: [] } },
      { id: 'create', path: 'src/new.js', operations: { edits: [], creations: input.candidate.creations } }],
    verify: candidate => {
      const workspace = createFileOperationWorkspace({ ...input, candidate });
      try { return fs.readFileSync(path.join(workspace.path, 'src/new.js'), 'utf8').includes('🦊'); }
      finally { assert.equal(workspace.close().complete, true); }
    } });
  assert.equal(result.passed, true); assert.deepEqual(result.contributors, ['edit', 'create']);
});

test('creation-only empty files have no invented originals', t => {
  const input = setup(t); input.task.editPaths = []; input.candidate.edits = [];
  input.candidate.creations[0].content = ''; input.candidate.files = input.candidate.creations;
  const workspace = createFileOperationWorkspace(input);
  assert.equal(fs.statSync(path.join(workspace.path, 'src/new.js')).size, 0);
  assert.deepEqual(workspace.receipt.editedPaths, []); assert.equal(workspace.close().complete, true);
});

test('stale inventory, appeared targets and forged candidates fail before allocation', t => {
  for (const change of [input => fs.writeFileSync(path.join(input.sourceRoot, 'src/new.js'), ''),
    input => fs.writeFileSync(path.join(input.sourceRoot, 'src/old.js'), 'changed'),
    input => { input.candidate.files[0].content = 'forged'; },
    input => { input.task.editPaths = ['../outside']; },
    input => { input.sourceRevision = 'b'.repeat(40); }]) {
    const input = setup(t); change(input);
    assert.throws(() => createFileOperationWorkspace(input));
    assert.deepEqual(fs.readdirSync(input.parentDir), []);
  }
});

test('symlinks in roots or source inventory are rejected', t => {
  for (const kind of ['root', 'parent', 'file', 'directory']) {
    const input = setup(t), link = path.join(path.dirname(input.sourceRoot), 'link');
    if (kind === 'root' || kind === 'parent') {
      fs.symlinkSync(kind === 'root' ? input.sourceRoot : input.parentDir, link);
      input[kind === 'root' ? 'sourceRoot' : 'parentDir'] = link;
    } else fs.symlinkSync(kind === 'file' ? 'old.js' : '.', path.join(input.sourceRoot, 'src/link'));
    assert.throws(() => createFileOperationWorkspace(input), /workspace_root|workspace_symlink/);
  }
});

test('parent cannot allocate candidates inside the frozen source', t => {
  const input = setup(t); input.parentDir = path.join(input.sourceRoot, 'src');
  assert.throws(() => createFileOperationWorkspace(input), /parent_inside_source/);
});

test('non-UTF8 editable source cannot be silently rewritten', t => {
  const input = setup(t); input.task.editPaths = ['binary']; input.candidate.edits = [];
  input.candidate.files[0] = { path: 'binary', content: '\ufffd\0' };
  assert.throws(() => createFileOperationWorkspace(input), /edit_encoding/);
  assert.deepEqual(fs.readdirSync(input.parentDir), []);
});

test('a source change during copying rejects and removes the owned copy', t => {
  const input = setup(t); let changed = false;
  patch(t, 'openSync', original => function (target, flags, ...rest) {
    if (!changed && typeof flags === 'number' && (flags & fs.constants.O_CREAT)) {
      changed = true; fs.writeFileSync(path.join(input.sourceRoot, 'src/old.js'), 'changed externally');
    }
    return original.call(this, target, flags, ...rest);
  });
  const error = failure(() => createFileOperationWorkspace(input));
  assert.equal(error.cleanup.complete, true); assert.deepEqual(fs.readdirSync(input.parentDir), []);
  assert.equal(fs.readFileSync(path.join(input.sourceRoot, 'src/old.js'), 'utf8'), 'changed externally');
});

test('partial writes are tracked and cleaned after a write failure', t => {
  const input = setup(t); let writes = 0;
  patch(t, 'writeSync', original => function (fd, buffer, offset, length, position) {
    if (++writes === 2) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return original.call(this, fd, buffer, offset, Math.min(length, 1), position);
  });
  const error = failure(() => createFileOperationWorkspace(input));
  assert.equal(error.reason, 'ENOSPC'); assert.equal(error.cleanup.complete, true);
  assert.deepEqual(fs.readdirSync(input.parentDir), []);
});

test('an appeared target is preserved on exclusive creation failure', t => {
  const input = setup(t); let raced = false;
  patch(t, 'openSync', original => function (target, flags, ...rest) {
    if (!raced && typeof flags === 'number' && (flags & fs.constants.O_CREAT) && target.endsWith('/src/new.js')) {
      raced = true; fs.writeFileSync(target, 'external');
    }
    return original.call(this, target, flags, ...rest);
  });
  const error = failure(() => createFileOperationWorkspace(input));
  assert.equal(error.reason, 'EEXIST'); assert.equal(error.cleanup.complete, false);
  assert.ok(error.cleanup.retained.includes('src/new.js'));
  assert.equal(fs.readFileSync(path.join(error.cleanup.path, 'src/new.js'), 'utf8'), 'external');
});

test('cleanup retains modified files and unexpected entries', t => {
  const input = setup(t), workspace = createFileOperationWorkspace(input);
  fs.writeFileSync(path.join(workspace.path, 'src/new.js'), 'external edit');
  fs.writeFileSync(path.join(workspace.path, 'unknown'), 'external file');
  const cleanup = workspace.close();
  assert.equal(cleanup.complete, false); assert.ok(cleanup.retained.includes('src/new.js'));
  assert.ok(cleanup.retained.includes('unknown'));
  assert.equal(fs.readFileSync(path.join(workspace.path, 'unknown'), 'utf8'), 'external file');
  assert.equal(fs.existsSync(path.join(workspace.path, 'src/old.js')), false);
});

test('cleanup does not traverse a substituted root', t => {
  const input = setup(t), workspace = createFileOperationWorkspace(input), moved = workspace.path + '-moved';
  fs.renameSync(workspace.path, moved); fs.mkdirSync(workspace.path);
  fs.writeFileSync(path.join(workspace.path, 'sentinel'), 'keep');
  const cleanup = workspace.close();
  assert.equal(cleanup.complete, false); assert.deepEqual(cleanup.retained, ['.']);
  assert.equal(fs.readFileSync(path.join(workspace.path, 'sentinel'), 'utf8'), 'keep');
  assert.equal(fs.existsSync(path.join(moved, 'src/old.js')), true);
});

test('cleanup preserves replacement symlinks and their targets', t => {
  const input = setup(t), workspace = createFileOperationWorkspace(input);
  const file = path.join(workspace.path, 'src/new.js'); fs.unlinkSync(file);
  fs.symlinkSync(path.join(input.sourceRoot, 'src/old.js'), file);
  assert.equal(workspace.close().complete, false); assert.equal(fs.lstatSync(file).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(input.sourceRoot, 'src/old.js'), 'utf8'), 'old\n');
});

test('a later creation failure removes earlier owned creations', t => {
  const input = setup(t); input.task.createPaths.push('src/second.js');
  input.candidate.creations.push({ path: 'src/second.js', content: 'second' });
  input.candidate.files.push({ path: 'src/second.js', content: 'second' });
  input.candidate.creationContract = createFileCreationContract({ ...input, createPaths: input.task.createPaths });
  patch(t, 'openSync', original => function (target, flags, ...rest) {
    if (typeof flags === 'number' && (flags & fs.constants.O_CREAT) && target.endsWith('/src/second.js')) {
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    }
    return original.call(this, target, flags, ...rest);
  });
  const error = failure(() => createFileOperationWorkspace(input));
  assert.equal(error.cleanup.complete, true); assert.ok(error.cleanup.removed.includes('src/new.js'));
});

test('an ambiguous write outcome is retained rather than deleted', t => {
  const input = setup(t); let failed = false;
  patch(t, 'writeSync', original => function (...args) {
    const count = original.apply(this, args);
    if (!failed) { failed = true; throw Object.assign(new Error('write outcome unknown'), { code: 'EIO' }); }
    return count;
  });
  const error = failure(() => createFileOperationWorkspace(input));
  assert.equal(error.cleanup.complete, false); assert.ok(error.cleanup.retained.includes('binary'));
  assert.deepEqual(fs.readFileSync(path.join(error.cleanup.path, 'binary')), Buffer.from([0xff, 0x00]));
});

test('replacements must remain lossless UTF-8', t => {
  const input = setup(t); input.candidate.edits[0].replace = '\ud800';
  input.candidate.files[0].content = '\ud800\n';
  assert.throws(() => createFileOperationWorkspace(input), /edit_encoding/);
  assert.deepEqual(fs.readdirSync(input.parentDir), []);
});

test('cleanup retains a workspace reached through a substituted parent', t => {
  const input = setup(t), workspace = createFileOperationWorkspace(input);
  const moved = input.parentDir + '-moved'; fs.renameSync(input.parentDir, moved);
  fs.symlinkSync(moved, input.parentDir);
  const cleanup = workspace.close();
  assert.equal(cleanup.complete, false); assert.deepEqual(cleanup.retained, ['.']);
  assert.equal(fs.readFileSync(path.join(workspace.path, 'src/new.js'), 'utf8'), 'new\r\n🦊\r\n');
});

test('restrictive umask permits copying and cleaning a partial write', t => {
  const input = setup(t), previous = process.umask(0o777);
  try {
    const workspace = createFileOperationWorkspace(input);
    assert.equal(workspace.close().complete, true);
    let writes = 0;
    patch(t, 'writeSync', original => function (fd, buffer, offset, length, position) {
      if (++writes === 2) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return original.call(this, fd, buffer, offset, Math.min(length, 1), position);
    });
    assert.equal(failure(() => createFileOperationWorkspace(input)).cleanup.complete, true);
  } finally { process.umask(previous); }
});
