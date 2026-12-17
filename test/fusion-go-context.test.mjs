import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {goDependencyContext, validateGoContextInventory} from '../scripts/fusion-go-context.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const file = (path, content) => ({path, content});
const selected = content => file('command/pr.go', `package command\n${content}\n`);
const run = (source, other, options = {}) => goDependencyContext({repositoryFiles: [source, ...other], originals: [source], files: [source], ...options});

test('adds exact same-package callee source without changing edit scope or caller inputs', () => {
  const source = selected('func status() { determineBaseRepo() }');
  const dependency = file('command/root.go', 'package command\nfunc determineBaseRepo() {}\n');
  const inputs = [source, dependency], before = structuredClone(inputs);
  const result = run(source, [dependency]);
  assert.deepEqual(result.contextFiles, [dependency]);
  assert.deepEqual(result.added, [{...dependency, sha256: hash(dependency.content), matchedNames: ['determineBaseRepo']}]);
  assert.equal(result.bytes, Buffer.byteLength(dependency.content));
  assert.equal(result.exhaustive, false);
  assert.deepEqual(inputs, before);
});

test('requires both directory and package identity and excludes tests and fixture code', () => {
  const source = selected('func status() { target() }');
  const other = [file('other/root.go', 'package command\nfunc target() {}'),
    file('command/different.go', 'package another\nfunc target() {}'),
    file('command/root_test.go', 'package command\nfunc target() {}'),
    file('command/testdata/root.go', 'package command\nfunc target() {}')];
  assert.deepEqual(run(source, other).added, []);
});

test('ignores references inside comments, interpreted strings, raw strings and runes', () => {
  const source = selected(String.raw`func status() {
// target()
/* target() */
a := "escaped \" target()"
b := ` + '`target()\nfunc phantom() {}`' + String.raw`
c := '\''
_ = a; _ = b; _ = c
}`);
  assert.deepEqual(run(source, [file('command/root.go', 'package command\nfunc target() {}')]).added, []);
});

test('handles Unicode declarations and calls', () => {
  const source = selected('func status() { 查询(); 𐐀() }');
  const dependency = file('command/unicode.go', 'package command\nfunc 查询() {}\nfunc 𐐀() {}');
  assert.deepEqual(run(source, [dependency]).added[0].matchedNames, ['查询', '𐐀']);
});

test('abstains for duplicated definitions rather than choosing a build variant', () => {
  const source = selected('func status() { target() }');
  const result = run(source, [file('command/unix.go', '//go:build unix\npackage command\nfunc target() {}'),
    file('command/windows.go', '//go:build windows\npackage command\nfunc target() {}')]);
  assert.deepEqual(result.added, []);
  assert.deepEqual(result.unresolved, [{path: source.path, name: 'target', reason: 'ambiguous-definition'}]);
});

test('abstains for parameter, short-declaration and variable shadowing', () => {
  const dependency = file('command/root.go', 'package command\nfunc target() {}');
  for (const body of ['func status(target func()) { target() }',
    'func status() { target := func() {}; target() }', 'func status() { var target func(); target() }',
    'func status() { var (\n target func()\n ); target() }',
    'func status() { target,\n other := func(){}, 0; target(); _ = other }']) {
    const result = run(selected(body), [dependency]);
    assert.deepEqual(result.added, []);
    assert.equal(result.unresolved[0].reason, 'possible-shadowing');
  }
});

test('does not resolve selector calls, explicit generic calls or method declarations as direct calls', () => {
  const source = selected('func (r receiver) target() {}\nfunc status() { receiver.target(); target[int]() }');
  assert.deepEqual(run(source, [file('command/root.go', 'package command\nfunc target[T any]() {}')]).added, []);
});

test('keeps existing context, counts its bytes, and adds only whole files within both limits', () => {
  const source = selected('func status() { alpha(); beta() }');
  const alpha = file('command/a.go', 'package command\nfunc alpha() {}');
  const beta = file('command/b.go', 'package command\nfunc beta() {}');
  const existing = file('command/context.go', 'read-only excerpt');
  const repositoryFiles = [source, alpha, beta, file(existing.path, 'package command\n')];
  const options = {repositoryFiles, originals: [source], files: [source], contextFiles: [existing], maxFiles: 2,
    maxBytes: Buffer.byteLength(existing.content) + Buffer.byteLength(alpha.content)};
  const result = goDependencyContext(options);
  assert.deepEqual(result.contextFiles, [existing, alpha]);
  assert.deepEqual(result.omitted, [{path: beta.path, reason: 'file-limit'}]);
  assert.deepEqual(goDependencyContext({...options, maxBytes: options.maxBytes - 1}).added.map(file => file.path), [beta.path]);
  assert.throws(() => goDependencyContext({...options, maxBytes: 1}), /existing_limit/);
});

test('ranks distinct matched names deterministically and handles multibyte byte boundaries', () => {
  const source = selected('func status() { alpha(); beta(); gamma(); gamma() }');
  const first = file('command/z.go', 'package command\nfunc alpha() {}\nfunc beta() {}\n// λ');
  const second = file('command/a.go', 'package command\nfunc gamma() {}');
  const result = run(source, [second, first], {maxFiles: 1, maxBytes: Buffer.byteLength(first.content)});
  assert.equal(result.added[0].path, first.path);
  assert.equal(run(source, [first, second], {maxFiles: 1, maxBytes: Buffer.byteLength(first.content)}).added[0].path, first.path);
  assert.equal(run(source, [first], {maxBytes: Buffer.byteLength(first.content) - 1}).added.length, 0);
});

test('rejects duplicate paths, changed original provenance and mismatched candidate sets', () => {
  const source = selected('func status() {}');
  assert.throws(() => run(source, [source]), /invalid_go_context_file/);
  assert.throws(() => goDependencyContext({repositoryFiles: [source], originals: [{...source, content: 'changed'}], files: [source]}), /original_mismatch/);
  assert.throws(() => goDependencyContext({repositoryFiles: [source], originals: [source], files: []}), /candidate_mismatch/);
  assert.throws(() => run(file('../pr.go', 'package command'), []), /invalid_go_context_file/);
});

test('reports malformed candidates without guessing dependencies', () => {
  const source = selected('func status() { target() }');
  const result = run(source, [file('command/root.go', 'package command\nfunc target() {}')], {files: [{...source, content: 'package command\nfunc status() { "unterminated'}]});
  assert.deepEqual(result.added, []);
  assert.equal(result.unresolved[0].reason, 'unparsed-candidate');
});


test('does not index a function literal as a package function', () => {
  const source = selected('func status() { target() }');
  assert.deepEqual(run(source, [file('command/root.go', 'package command\nvar target = func() {}')]).added, []);
});


test('bounds repeated malformed declarations and literal-only token floods', {timeout: 2000}, () => {
  const original = selected('func status() {}');
  for (const content of ['package command\n' + 'func '.repeat(50000), 'package command\n' + '"" '.repeat(70000)]) {
    const result = run(original, [], {files: [{...original, content}]});
    assert.deepEqual(result.added, []);
    assert.equal(result.unresolved[0].reason, 'unparsed-candidate');
  }
});


test('inventory preflight validates unselected files and the combined package scan without parsing', () => {
  assert.doesNotThrow(() => validateGoContextInventory([file('other/a.go', 'not parsed')]));
  assert.throws(() => validateGoContextInventory([file('other/big.txt', 'x'.repeat(262145))]), /invalid_go_context_file/);
  assert.throws(() => validateGoContextInventory(Array.from({length: 257}, (_, i) => file(`other/f${i}.go`, ''))), /go_context_package_limit/);
  assert.throws(() => validateGoContextInventory(Array.from({length: 130}, (_, i) => file(`a/f${i}.go`, '')).concat(
    Array.from({length: 130}, (_, i) => file(`b/f${i}.go`, '')))), /go_context_package_limit/);
  assert.throws(() => validateGoContextInventory(Array.from({length: 4097}, (_, i) => file(`other/f${i}.txt`, ''))), /invalid_go_context_files/);
});


test('inventory preflight bounds eight selectable directories rather than unrelated repository files', () => {
  const files = Array.from({length: 300}, (_, i) => file(`package${i}/main.go`, 'package example\nfunc main() {}\n'));
  assert.doesNotThrow(() => validateGoContextInventory(files));
  const selected = files.slice(0, 8);
  assert.doesNotThrow(() => goDependencyContext({repositoryFiles: files, originals: selected, files: selected}));
  assert.throws(() => goDependencyContext({repositoryFiles: files, originals: files.slice(0, 9), files: files.slice(0, 9)}), /invalid_go_context_files/);
  assert.throws(() => validateGoContextInventory(Array.from({length: 9}, (_, d) =>
    Array.from({length: 33}, (_, i) => file(`package${d}/f${i}.go`, 'package example\n'))).flat()), /go_context_package_limit/);
});

test('preflight bounds bytes independently from file counts across selectable directories', () => {
  const content = 'package example\n' + ' '.repeat(262100);
  const files = Array.from({length: 9}, (_, d) => Array.from({length: 4}, (_, i) => file(`package${d}/f${i}.go`, content))).flat();
  assert.doesNotThrow(() => validateGoContextInventory(files));
  files.push(file('package0/extra.go', content));
  assert.throws(() => validateGoContextInventory(files), /go_context_package_limit/);
});


test('retrieves a direct helper method on the named enclosing receiver', () => {
  const source = selected('type balancer struct {}\nfunc (lb *balancer) update() { lb.refresh() }');
  const helper = file('command/remote.go', 'package command\nfunc (lb *balancer) refresh() {}\n');
  const result = run(source, [helper]);
  assert.deepEqual(result.contextFiles, [helper]);
  assert.deepEqual(result.added[0].matchedNames, ['balancer.refresh']);
});

test('receiver method lookup normalizes pointers but keeps named types separate', () => {
  for (const receiver of ['balancer', '*balancer']) {
    const source = selected(`func (lb ${receiver}) update() { lb.refresh() }`);
    const helper = file('command/remote.go', 'package command\nfunc (other balancer) refresh() {}');
    const unrelated = file('command/other.go', 'package command\nfunc (other another) refresh() {}');
    assert.deepEqual(run(source, [unrelated, helper]).contextFiles, [helper]);
  }
});

test('receiver shadowing in parameters, locals and nested functions abstains conservatively', () => {
  const helper = file('command/remote.go', 'package command\nfunc (lb balancer) refresh() {}');
  for (const method of [
    'func (lb balancer) update(lb another) { lb.refresh() }',
    'func (lb balancer) update() { lb := another{}; lb.refresh() }',
    'func (lb balancer) update() { var lb another; lb.refresh() }',
    'func (lb balancer) update() { f := func(lb another) { lb.refresh() }; _ = f }',
  ]) {
    const result = run(selected(method), [helper]);
    assert.deepEqual(result.added, []);
    assert.equal(result.unresolved[0].reason, 'possible-shadowing');
  }
});

test('an independently bound receiver call survives another method shadowing the same name', () => {
  const source = selected('func (lb balancer) first() { lb := another{}; lb.refresh() }\nfunc (lb balancer) second() { lb.refresh() }');
  const helper = file('command/remote.go', 'package command\nfunc (lb balancer) refresh() {}');
  assert.deepEqual(run(source, [helper]).contextFiles, [helper]);
});

test('receiver lookup excludes unrelated selectors, chains, expressions and generic receivers', () => {
  const helper = file('command/remote.go', 'package command\nfunc (lb balancer) refresh() {}');
  for (const method of [
    'func (lb balancer) update() { other.refresh(); lb.child.refresh(); (lb).refresh(); balancer.refresh(lb) }',
    'func (lb balancer[T]) update() { lb.refresh() }',
    'func (lb pkg.balancer) update() { lb.refresh() }',
    'func update() { lb.refresh() }',
    'func (lb balancer) update() { lb.refresh[int]() }',
    'func (lb balancer) update( { lb.refresh() }',
  ]) assert.deepEqual(run(selected(method), [helper]).added, []);
});

test('receiver lookup rejects build variants and retains directory and package bounds', () => {
  const source = selected('func (lb balancer) update() { lb.refresh() }');
  const helpers = [file('command/linux.go', '//go:build linux\npackage command\nfunc (lb balancer) refresh() {}'),
    file('command/windows.go', '//go:build windows\npackage command\nfunc (lb *balancer) refresh() {}')];
  const result = run(source, helpers);
  assert.deepEqual(result.added, []);
  assert.equal(result.unresolved[0].name, 'balancer.refresh');
  assert.equal(result.unresolved[0].reason, 'ambiguous-definition');
  assert.deepEqual(run(source, [file('other/helper.go', helpers[0].content),
    file('command/helper.go', 'package other\nfunc (lb balancer) refresh() {}')]).added, []);
});

test('method calls in comments and literals do not add context or shadow a receiver', () => {
  const source = selected('func (lb balancer) update() { /* lb := another{} */ _ = "lb.refresh()"; lb.refresh() }');
  const helper = file('command/remote.go', 'package command\nfunc (lb balancer) refresh() {}');
  assert.deepEqual(run(source, [helper]).contextFiles, [helper]);
  assert.deepEqual(run(selected('func (lb balancer) update() { /* lb.refresh() */ _ = "lb.refresh()" }'), [helper]).added, []);
});

test('receiver method context keeps whole-file byte limits and original hashes', () => {
  const source = selected('func (lb balancer) update() { lb.refresh() }');
  const helper = file('command/remote.go', 'package command\nfunc (lb balancer) refresh() {}');
  const result = run(source, [helper], {maxBytes: Buffer.byteLength(helper.content) - 1});
  assert.deepEqual(result.added, []);
  assert.deepEqual(result.omitted, [{path: helper.path, reason: 'byte-limit'}]);
  assert.equal(run(source, [helper]).added[0].sha256, hash(helper.content));
});


test('an incompletely scanned nested signature cannot hide a receiver shadow', () => {
  const helper = file('command/remote.go', 'package command\nfunc (lb balancer) refresh() {}');
  const shadowed = 'func (lb balancer) update() { f := func(_ struct{}, lb another) { lb.refresh() }; _ = f }';
  const result = run(selected(shadowed), [helper]);
  assert.deepEqual(result.added, []);
  assert.equal(result.unresolved[0].reason, 'possible-shadowing');
  assert.deepEqual(run(selected(shadowed + '\nfunc (lb balancer) other() { lb.refresh() }'), [helper]).contextFiles, [helper]);
});
