import assert from 'node:assert/strict';
import test from 'node:test';
import { repairGoUnusedImports } from './fusion-go-unused-imports.mjs';

const file = { path: 'internal/example/probe_test.go', content: 'package example\nimport (\n\t"testing"\n\t"time"\n)\nfunc TestExample(t *testing.T) {}\n' };
const diagnostic = 'internal/example/probe_test.go:4:2: "time" imported and not used';
const repair = (diagnostics = diagnostic, files = [file]) => repairGoUnusedImports({ files, editPaths: [file.path], diagnostics });

test('removes only the declared unused import and records exact source hashes', () => {
  const result = repair();
  assert.equal(result.files[0].content, file.content.replace('\t"time"\n', ''));
  assert.deepEqual(result.edits, [{ path: file.path, line: 4, column: 2, importPath: 'time' }]);
  assert.match(result.provenance[0].beforeSha256, /^[a-f0-9]{64}$/);
  assert.notEqual(result.provenance[0].beforeSha256, result.provenance[0].afterSha256);
  assert.equal(file.content.includes('"time"'), true);
});

test('accepts single imports and multiple original line positions without shifting later edits', () => {
  const single = { path: 'example.go', content: 'package example\nimport "time"\n' };
  const result = repairGoUnusedImports({ files: [single, file], editPaths: [single.path, file.path],
    diagnostics: '# example\nexample.go:2:8: "time" imported and not used\n' + diagnostic + '\n' });
  assert.equal(result.files[0].content, 'package example\n');
  assert.equal(result.files[1].content, file.content.replace('\t"time"\n', ''));
});

test('rejects mixed, stale, duplicate and undeclared diagnostics instead of partially repairing', () => {
  for (const diagnostics of [diagnostic + '\nundefined: nope', diagnostic + '\n' + diagnostic,
    diagnostic.replace(':4:2:', ':4:1:'), diagnostic.replace('"time"', '"os"'),
    diagnostic.replace(file.path, '../probe_test.go'), diagnostic.replace(file.path, 'another.go')]) {
    assert.equal(repair(diagnostics), null);
  }
  assert.equal(repairGoUnusedImports({ files: [file], editPaths: [], diagnostics: diagnostic }), null);
});

test('does not remove string constants, aliased imports or imports with comments', () => {
  for (const content of [file.content.replace('import (', 'var values = []string{').replace(')\n', '}\n'),
    file.content.replace('"time"', 'clock "time"'), file.content.replace('"time"', '"time" // retain context')]) {
    assert.equal(repair(diagnostic, [{ ...file, content }]), null);
  }
});

for (const [name, open, close] of [
  ['raw string', 'const sample = `', '`'],
  ['block comment', '/* Package example documents an import.', '*/'],
]) {
  test(`keeps import examples inside a ${name} when a diagnostic is stale`, () => {
    for (const declaration of [['import "time"'], ['import (', '\t"time"', ')']]) {
      const lines = ['package example', open, ...declaration, close, ''];
      const line = lines.findIndex(value => value.includes('"time"'));
      const column = lines[line].indexOf('"time"') + 1;
      const stale = `${file.path}:${line + 1}:${column}: "time" imported and not used`;
      assert.equal(repair(stale, [{ ...file, content: lines.join('\n') }]), null);
    }
  });
}

test('accepts a real import after documentation containing Go delimiters', () => {
  const doc = '/* example: `import "time"` — documentation */\n// delimiters: /* and `\n';
  const documented = { ...file, content: doc + file.content };
  const result = repair(diagnostic.replace(':4:2:', ':6:2:'), [documented]);
  assert.equal(result.files[0].content, doc + file.content.replace('\t"time"\n', ''));
});
