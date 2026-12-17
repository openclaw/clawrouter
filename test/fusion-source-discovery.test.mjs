import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {SourceDiscovery} from '../scripts/fusion-source-discovery.mjs';
import {anchoredSources} from '../scripts/fusion-anchored-edits.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const revision = 'a'.repeat(40);
const files = [
  {path: 'README.md', content: 'base documentation'},
  {path: 'src/parser.go', content: 'package parser\nfunc Parse() {}\nfunc Format() {}'},
  {path: 'src/parser_test.go', content: 'package parser\nfunc TestParse() {}'},
  {path: 'src/util.go', content: 'package parser\nfunc Helper() {}'},
];
const session = options => new SourceDiscovery({files, sourceRevision: revision, ...options});

test('case-insensitive search is explicit and preserves source spelling and hashes', () => {
  assert.deepEqual(session().execute({action: 'search', query: 'parse()'}).matches, []);
  const discovery = session({caseSensitiveSearch: false, readOnlyPaths: ['src/parser_test.go']});
  const found = discovery.execute({action: 'search', query: 'parse()'});
  assert.deepEqual(found.matches.map(row => [row.path, row.line]), [['src/parser.go', 2], ['src/parser_test.go', 2]]);
  assert.equal(found.matches[1].readOnly, true);
  const lines = discovery.execute({action: 'search', query: 'FUNC PARSE', mode: 'lines'});
  assert.equal(lines.matches[0].line, 2);
  assert.equal(lines.matches[0].content, 'func Parse() {}');
  assert.equal(discovery.receipt().caseSensitiveSearch, false);
  assert.equal(discovery.receipt().sourceManifestSha256, session().receipt().sourceManifestSha256);
});

test('folded file and line search retain line coordinates after expanding Unicode case mappings', () => {
  const discovery = new SourceDiscovery({files: [{path: 'a.go', content: 'İ\nAlpha\nALPHA\n'}],
    sourceRevision: revision, caseSensitiveSearch: false});
  assert.equal(discovery.execute({action: 'search', query: 'alpha'}).matches[0].line, 2);
  const page = discovery.execute({action: 'search', query: 'alpha', mode: 'lines', limit: 1, offset: 1});
  assert.equal(page.matches[0].line, 3);
  assert.equal(page.matches[0].content, 'ALPHA');
  assert.equal(page.totalMatches, 2);
  assert.deepEqual(discovery.execute({action: 'list', prefix: 'A'}).matches, []);
});

test('search case policy requires a boolean', () => {
  for (const caseSensitiveSearch of [null, 'false', 0]) {
    assert.throws(() => session({caseSensitiveSearch}), /invalid_discovery_limits/);
  }
});

test('caseless literal matching handles contextual sigma without accepting patterns', () => {
  const discovery = new SourceDiscovery({files: [{path: 'a.go', content: 'ΟΣ\nσ ς\na.*b\na123b\n'}],
    sourceRevision: revision, caseSensitiveSearch: false});
  const sigma = discovery.execute({action: 'search', query: 'Σ', mode: 'lines'});
  assert.deepEqual(sigma.matches.map(row => row.content), ['ΟΣ', 'σ ς']);
  const literal = discovery.execute({action: 'search', query: 'A.*B', mode: 'lines'});
  assert.deepEqual(literal.matches.map(row => row.content), ['a.*b']);
});

test('per-call result bounds shrink reads without changing the session ceiling', () => {
  const source = [{path: 'value.go', content: Array.from({length: 100}, () => 'const value = "abcdefghij";\n').join('')}];
  const discovery = new SourceDiscovery({files: source, sourceRevision: revision, maxResultBytes: 4096, fitReadResults: true});
  const read = {action: 'read', selectors: ['value.go'], pageLines: 100};
  const small = discovery.execute(read, {maxResultBytes: 512});
  const normal = discovery.execute(read);
  assert.ok(Buffer.byteLength(JSON.stringify(small)) <= 512);
  assert.ok(small.views[0].endLine < normal.views[0].endLine);
  assert.throws(() => discovery.execute(read, {maxResultBytes: 4097}), /invalid_discovery_result_limit/);
});

test('invalid selectors report bounded source metadata without executing a corrected read', () => {
  const discovery = session({readOnlyPaths: ['src/parser_test.go']});
  assert.throws(() => discovery.execute({action: 'read', selectors: ['src/parser.go:1-900', 'path:src/parser_test.go:1-900']}), error => {
    assert.equal(error.message, 'invalid_discovery_selectors');
    assert.deepEqual(error.selectorHints, [
      {path: 'src/parser.go', totalLines: 3, readOnly: false},
      {path: 'src/parser_test.go', totalLines: 2, readOnly: true},
    ]);
    assert.ok(Object.isFrozen(error.selectorHints));
    assert.doesNotMatch(JSON.stringify(error.selectorHints), /func Parse|func TestParse/);
    return true;
  });
  assert.deepEqual(discovery.receipt().actions.map(action => action.ok), [false]);
  assert.equal(discovery.execute({action: 'read', selectors: ['src/parser.go']}).views[0].content, files[1].content);
});

test('unknown selector paths are not reflected as hints', () => {
  const discovery = session();
  assert.throws(() => discovery.execute({action: 'read', selectors: ['private-missing.go:1-900']}), error => {
    assert.deepEqual(error.selectorHints, []);
    return true;
  });
});

test('discovers files, searches and reads before freezing a worker handoff', () => {
  const discovery = session();
  const listing = discovery.execute({action: 'list', prefix: 'src/', limit: 2});
  assert.deepEqual(listing.matches.map(file => file.path), ['src/parser.go', 'src/parser_test.go']);
  assert.equal(listing.nextOffset, 2);
  const search = discovery.execute({action: 'search', query: 'func Parse'});
  assert.deepEqual(search.matches, [{path: 'src/parser.go', totalLines: 3, line: 2}]);
  const read = discovery.execute({action: 'read', selectors: ['src/parser.go:2-3'], pageLines: 1});
  assert.equal(read.views[0].content, 'func Parse() {}');
  assert.equal(read.views[0].truncated, true);
  const selection = discovery.execute({action: 'select', editPaths: ['src/parser.go'],
    readOnlyPaths: ['src/parser_test.go'], selectors: ['src/parser.go:2-3', 'src/parser_test.go']});
  assert.equal(selection.sourceRevision, revision);
  assert.equal(selection.sourceHashes['src/parser.go'], hash(files[1].content));
  assert.deepEqual(selection.sourceWindows[0], {path: 'src/parser.go', startLine: 2, endLine: 3});
  assert.ok(discovery.receipt().closed);
  assert.throws(() => discovery.execute({action: 'list'}), /discovery_closed/);
});

test('captures immutable source and deterministic manifests', () => {
  const mutable = files.map(file => ({...file}));
  const a = new SourceDiscovery({files: mutable, sourceRevision: revision});
  const b = new SourceDiscovery({files: [...files].reverse(), sourceRevision: revision});
  assert.equal(a.receipt().sourceManifestSha256, b.receipt().sourceManifestSha256);
  mutable[1].content = 'changed';
  assert.equal(a.execute({action: 'read', selectors: ['src/parser.go']}).views[0].content, files[1].content);
});

test('receipts retain hashes, not source or search text', () => {
  const discovery = session();
  discovery.execute({action: 'search', query: 'base documentation'});
  discovery.execute({action: 'read', selectors: ['README.md']});
  const receipt = discovery.receipt();
  assert.doesNotMatch(JSON.stringify(receipt), /documentation|README|query/);
  assert.equal(receipt.actions.length, 2);
  assert.ok(receipt.actions.every(action => /^[a-f0-9]{64}$/.test(action.outputSha256)));
  assert.throws(() => { receipt.actions.push({}); }, TypeError);
});

test('invalid actions and unserializable inputs consume the action budget', () => {
  const discovery = session({maxActions: 2});
  assert.throws(() => discovery.execute({action: 'execute', command: 'anything'}), /invalid_discovery_action/);
  const circular = {action: 'list'};
  circular.self = circular;
  assert.throws(() => discovery.execute(circular), /invalid_discovery_request/);
  assert.equal(discovery.receipt().actions.length, 2);
  assert.throws(() => discovery.execute({action: 'list'}), /discovery_action_limit/);
});

test('rejects traversal, duplicate paths and unpinned sources', () => {
  for (const path of ['/x', '../x', 'a/../x', '.git/config', 'a\\x', 'a:x']) {
    assert.throws(() => new SourceDiscovery({files: [{path, content: ''}], sourceRevision: revision}), /invalid_discovery_file/);
  }
  assert.throws(() => session({sourceRevision: 'main'}), /invalid_discovery_revision/);
  assert.throws(() => session({files: [files[0], files[0]]}), /duplicate_discovery_path/);
  assert.throws(() => session({files: [{path: 'x', content: Buffer.from('x')}]}), /invalid_discovery_file/);
});

test('rejects unknown inputs, selectors and overlapping windows', () => {
  const discovery = session();
  for (const request of [
    {action: 'list', extra: true}, {action: 'search', query: ''}, {action: 'list', prefix: '../'},
    {action: 'read', selectors: ['missing.go']}, {action: 'read', selectors: ['src/parser.go:4-5']},
    {action: 'select', editPaths: ['src/parser.go'], readOnlyPaths: ['src/parser.go']},
    {action: 'select', editPaths: ['src/parser.go'], selectors: ['README.md']},
    {action: 'select', editPaths: ['src/parser.go'], selectors: ['src/parser.go:1-2', 'src/parser.go:2-3']},
  ]) assert.throws(() => discovery.execute(request));
  assert.equal(discovery.receipt().closed, false);
});

test('supports explicit source windows without weakening full-source hashes', () => {
  const content = 'x'.repeat(3000) + '\nsmall\n' + 'y'.repeat(3000);
  const discovery = session({files: [{path: 'large.go', content}], maxSelectedBytes: 1024});
  assert.throws(() => discovery.execute({action: 'select', editPaths: ['large.go']}), /discovery_selection_limit/);
  const selected = discovery.execute({action: 'select', editPaths: ['large.go'], selectors: ['large.go:2-2']});
  assert.equal(selected.sourceHashes['large.go'], hash(content));
  assert.deepEqual(selected.sourceWindows, [{path: 'large.go', startLine: 2, endLine: 2}]);
  assert.throws(() => { selected.editPaths[0] = 'changed'; }, TypeError);
});

test('bounds tool output and allows a narrower retry', () => {
  const discovery = session({files: [{path: 'large.go', content: 'x'.repeat(3000) + '\nsmall'}], maxResultBytes: 1024});
  assert.throws(() => discovery.execute({action: 'read', selectors: ['large.go']}), /discovery_output_limit/);
  assert.equal(discovery.execute({action: 'read', selectors: ['large.go:2-2']}).views[0].content, 'small');
});

test('newline-terminated windows feed the anchored worker without a phantom line', () => {
  const source = [{path: 'x.go', content: 'package p\n'}];
  const discovery = session({files: source});
  const read = discovery.execute({action: 'read', selectors: ['x.go'], pageLines: 1});
  assert.equal(read.views[0].totalLines, 1);
  assert.equal(read.views[0].truncated, false);
  const selection = discovery.execute({action: 'select', editPaths: ['x.go']});
  assert.deepEqual(selection.sourceWindows, [{path: 'x.go', startLine: 1, endLine: 1}]);
  const worker = anchoredSources({editPaths: ['x.go']}, source, {windows: { 'x.go': selection.sourceWindows.map(({startLine, endLine}) => ({startLine, endLine})) }});
  assert.equal(worker[0].lineCount, 1);
  assert.equal(worker[0].content, '1|package p\n');
});

test('empty files are listed but cannot supply anchored read or edit windows', () => {
  const discovery = session({files: [{path: 'empty.go', content: ''}]});
  assert.equal(discovery.execute({action: 'list'}).matches[0].bytes, 0);
  assert.throws(() => discovery.execute({action: 'read', selectors: ['empty.go']}), /empty_discovery_source/);
  assert.throws(() => discovery.execute({action: 'select', editPaths: ['empty.go']}), /empty_discovery_source/);
});


test('freezes and advertises read-only policy before accepting a selection', () => {
  const policy = ['src/parser_test.go'];
  const discovery = session({readOnlyPaths: policy});
  policy.length = 0;
  const listed = discovery.execute({action: 'list'});
  assert.equal(listed.matches.find(file => file.path === 'src/parser_test.go').readOnly, true);
  assert.equal(discovery.execute({action: 'search', query: 'TestParse'}).matches[0].readOnly, true);
  assert.equal(discovery.execute({action: 'read', selectors: ['src/parser_test.go']}).views[0].readOnly, true);
  assert.throws(() => discovery.execute({action: 'select', editPaths: ['src/parser_test.go']}), /discovery_readonly_path/);
  assert.equal(discovery.receipt().closed, false);
  const selection = discovery.execute({action: 'select', editPaths: ['src/parser.go'], readOnlyPaths: ['src/parser_test.go']});
  assert.equal(selection.sourcePolicySha256, discovery.receipt().sourcePolicySha256);
  assert.notEqual(selection.sourcePolicySha256, session().receipt().sourcePolicySha256);
});

test('rejects unknown or duplicate read-only policy paths', () => {
  assert.throws(() => session({readOnlyPaths: ['missing.go']}), /invalid_discovery_readonly_policy/);
  assert.throws(() => session({readOnlyPaths: ['src/parser.go', 'src/parser.go']}), /invalid_discovery_readonly_policy/);
});


test('listing and search expose exact bounds usable for short and newline-terminated files', () => {
  const inputs = [
    {path: 'short.go', content: 'first\r\nlast\r\n'},
    {path: 'empty.go', content: ''},
    {path: 'single.go', content: 'last'},
  ];
  const discovery = session({files: inputs});
  const listed = discovery.execute({action: 'list'});
  assert.deepEqual(listed.matches.map(({path, totalLines}) => ({path, totalLines})), [
    {path: 'empty.go', totalLines: 0}, {path: 'short.go', totalLines: 2}, {path: 'single.go', totalLines: 1},
  ]);
  const found = discovery.execute({action: 'search', query: 'last'});
  assert.deepEqual(found.matches, [
    {path: 'short.go', totalLines: 2, line: 2}, {path: 'single.go', totalLines: 1, line: 1},
  ]);
  const selectors = found.matches.map(({path, totalLines}) => `${path}:1-${totalLines}`);
  const views = discovery.execute({action: 'read', selectors}).views;
  assert.deepEqual(views.map(view => view.truncated), [false, false]);
  const selection = discovery.execute({action: 'select', editPaths: found.matches.map(file => file.path), selectors});
  assert.deepEqual(selection.sourceWindows, [
    {path: 'short.go', startLine: 1, endLine: 2}, {path: 'single.go', startLine: 1, endLine: 1},
  ]);
});


test('line search paginates every matching line across shared callers', () => {
  const discovery = session({files: [
    {path: 'b.go', content: 'call Shared()\r\nShared() again\r\n'},
    {path: 'a.go', content: 'Shared()\nignore\nShared(); Shared()\n'},
  ], readOnlyPaths: ['b.go']});
  const first = discovery.execute({action: 'search', mode: 'lines', query: 'Shared()', limit: 2});
  assert.equal(first.totalMatches, 4);
  assert.equal(first.nextOffset, 2);
  assert.deepEqual(first.matches, [
    {path: 'a.go', line: 1, totalLines: 3, content: 'Shared()'},
    {path: 'a.go', line: 3, totalLines: 3, content: 'Shared(); Shared()'},
  ]);
  const second = discovery.execute({action: 'search', mode: 'lines', query: 'Shared()', offset: first.nextOffset, limit: 1});
  assert.deepEqual(second.matches, [{path: 'b.go', line: 1, totalLines: 2, content: 'call Shared()', readOnly: true}]);
  const last = discovery.execute({action: 'search', mode: 'lines', query: 'Shared()', offset: second.nextOffset, limit: 1});
  assert.equal(last.nextOffset, null);
  assert.deepEqual(last.matches, [{path: 'b.go', line: 2, totalLines: 2, content: 'Shared() again', readOnly: true}]);
  assert.doesNotMatch(JSON.stringify(discovery.receipt()), /Shared|a.go|b.go/);
});

test('line search handles empty results and rejects invalid modes or out-of-range pages', () => {
  const discovery = session();
  assert.deepEqual(discovery.execute({action: 'search', mode: 'lines', query: 'missing'}),
    {matches: [], totalMatches: 0, nextOffset: null});
  for (const mode of ['regex', {}, null]) assert.throws(() => discovery.execute({action: 'search', mode, query: 'Parse'}), /invalid_discovery_search_mode/);
  assert.throws(() => discovery.execute({action: 'search', mode: 'lines', query: 'Parse', offset: 3}), /invalid_discovery_page/);
  assert.throws(() => discovery.execute({action: 'list', mode: 'lines'}), /invalid_discovery_fields/);
});

test('line search retains result bounds and supports narrower pages after overflow', () => {
  const discovery = session({files: [{path: 'a.go', content: ('Match '+'x'.repeat(500)+'\n').repeat(4)}], maxResultBytes: 1024});
  assert.throws(() => discovery.execute({action: 'search', mode: 'lines', query: 'Match'}), /discovery_output_limit/);
  const page = discovery.execute({action: 'search', mode: 'lines', query: 'Match', limit: 1});
  assert.equal(page.matches.length, 1);
  assert.equal(page.totalMatches, 4);
  assert.equal(page.nextOffset, 1);
  assert.equal(discovery.receipt().actions[0].ok, false);
  assert.equal(discovery.receipt().actions[1].ok, true);
});

test('opt-in read fitting preserves whole lines and truthful continuation metadata', () => {
  const lines=Array.from({length:30},(_,i)=>`${i}: ${'"\\🙂'.repeat(30)}`);
  const input=[{path:'a.js',content:lines.join('\n')},{path:'b.js',content:lines.join('\n')}];
  const discovery=session({files:input,readOnlyPaths:['b.js'],maxResultBytes:1024,fitReadResults:true});
  const result=discovery.execute({action:'read',selectors:['a.js:3-24','b.js:2-20'],pageLines:20});
  assert.ok(Buffer.byteLength(JSON.stringify(result))<=1024);
  for(const [index,view] of result.views.entries()){
    const start=index===0?3:2;
    assert.equal(view.startLine,start);assert.ok(view.endLine>=start);assert.ok(view.endLine<20);
    assert.equal(view.content,lines.slice(start-1,view.endLine).join('\n'));
    assert.equal(view.truncated,true);assert.equal(view.nextLine,view.endLine+1);assert.equal(view.totalLines,30);
  }
  assert.equal(result.views[1].readOnly,true);
  assert.equal(discovery.receipt().actions.length,1);assert.equal(discovery.receipt().fitReadResults,true);
});

test('fitting cannot split a single oversized source line', () => {
  const discovery=session({files:[{path:'large.js',content:'x'.repeat(3000)+'\nsmall\n'}],maxResultBytes:1024,fitReadResults:true});
  assert.throws(()=>discovery.execute({action:'read',selectors:['large.js']}),/discovery_output_limit/);
  const result=discovery.execute({action:'read',selectors:['large.js:2-2']});
  assert.equal(result.views[0].content,'small');assert.equal(result.views[0].endLine,2);
  assert.equal(result.views[0].truncated,false);assert.equal(result.views[0].nextLine,undefined);
});

test('fitting also handles the source viewer intermediate byte ceiling', () => {
  const input=['a.js','b.js','c.js'].map(path=>({path,content:('x'.repeat(600)+'\n').repeat(400)}));
  const discovery=session({files:input,maxResultBytes:4096,fitReadResults:true});
  const result=discovery.execute({action:'read',selectors:input.map(f=>f.path),pageLines:400});
  assert.ok(Buffer.byteLength(JSON.stringify(result))<=4096);
  assert.ok(result.views.every(view=>view.truncated&&view.endLine>=1&&view.nextLine===view.endLine+1));
});

test('read fitting is explicit and rejects invalid option values', () => {
  assert.throws(()=>session({fitReadResults:'yes'}),/invalid_discovery_limits/);
  const discovery=session({files:[{path:'large.js',content:('x'.repeat(300)+'\n').repeat(20)}],maxResultBytes:1024});
  assert.throws(()=>discovery.execute({action:'read',selectors:['large.js']}),/discovery_output_limit/);
  assert.equal(discovery.receipt().fitReadResults,undefined);
});

const longSelectionFiles = [{path: 'long.go', content: Array.from({length: 1300}, (_, i) => `line ${i + 1}\r\n`).join('')}];
const longSelection = {action: 'select', editPaths: ['long.go'], selectors: ['long.go:17-472']};
const splitSession = options => session({files: longSelectionFiles, splitSelectionWindows: true, ...options});

test('selection splitting preserves exact coverage and binds original and normalized requests', () => {
  const discovery = splitSession();
  const selected = discovery.execute(longSelection);
  assert.deepEqual(selected.sourceWindows, [
    {path: 'long.go', startLine: 17, endLine: 416}, {path: 'long.go', startLine: 417, endLine: 472},
  ]);
  assert.deepEqual(selected.editPaths, longSelection.editPaths);
  assert.equal(selected.sourceHashes['long.go'], hash(longSelectionFiles[0].content));
  assert.equal(discovery.receipt().splitSelectionWindows, true);
  assert.equal(discovery.receipt().actions[0].inputSha256, hash(JSON.stringify(longSelection)));
  assert.equal(discovery.receipt().actions[0].normalizedInputSha256,
    hash(JSON.stringify({...longSelection, selectors: ['long.go:17-416', 'long.go:417-472']})));
  assert.deepEqual(longSelection.selectors, ['long.go:17-472']);
});

test('splitting is opt-in and leaves short and bare selectors unchanged', () => {
  assert.throws(() => session({files: longSelectionFiles}).execute(longSelection), /invalid_discovery_selectors/);
  for (const selector of ['long.go:17-416', 'long.go']) {
    const request = {...longSelection, selectors: [selector]};
    const original = session({files: longSelectionFiles}).execute(request);
    const split = splitSession();
    assert.deepEqual(split.execute(request), original);
    assert.equal(split.receipt().actions[0].normalizedInputSha256, undefined);
  }
  assert.equal(session().receipt().splitSelectionWindows, undefined);
  for (const value of [null, 1, 'true']) assert.throws(() => session({splitSelectionWindows: value}), /invalid_discovery_limits/);
});

test('splitting does not relax read ranges or malformed selection bounds', () => {
  assert.throws(() => splitSession().execute({action: 'read', selectors: ['long.go:1-456']}), /invalid_discovery_selectors/);
  for (const selector of ['long.go:0-456', 'long.go:1-1301', 'long.go:2-1', 'long.go:1-2:3', 'missing.go:1-456',
    'long.go:1-9007199254740992']) {
    assert.throws(() => splitSession().execute({...longSelection, selectors: [selector]}), /invalid_discovery_selectors/);
  }
});

test('split selections retain overlap, window-count and protected-path limits', () => {
  for (const selectors of [['long.go:1-1201'], ['long.go:1-1000', 'long.go:1001-1200'],
    ['long.go:1-456', 'long.go:456-500']]) {
    assert.throws(() => splitSession().execute({...longSelection, selectors}), /invalid_discovery_windows/);
  }
  assert.throws(() => splitSession({readOnlyPaths: ['long.go']}).execute(longSelection), /discovery_readonly_path/);
  const files = Array.from({length: 8}, (_, i) => ({...longSelectionFiles[0], path: `file${i}.go`}));
  assert.throws(() => splitSession({files}).execute({action: 'select', editPaths: files.map(file => file.path),
    selectors: [...files.map(file => `${file.path}:1-1200`), 'file0.go:1201-1202']}), /invalid_discovery_selectors/);
});

test('split selections enforce the same exact UTF-8 source-byte budget', () => {
  const content = longSelectionFiles[0].content.split(/(?<=\n)/).slice(16, 472).join('');
  assert.throws(() => splitSession({maxSelectedBytes: Buffer.byteLength(content) - 1}).execute(longSelection), /discovery_selection_limit/);
  assert.equal(splitSession({maxSelectedBytes: Buffer.byteLength(content)}).execute(longSelection).sourceWindows.length, 2);
});
