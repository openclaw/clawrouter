export class GoSourceSyntaxError extends Error {
  constructor(path, line, column, description) {
    super('invalid_go_source');
    this.name = 'GoSourceSyntaxError';
    this.path = path;
    this.line = line;
    this.column = column;
    this.diagnostics = `${path}:${line}:${column}: ${description}`;
  }
}

export function identifyGoSourceSyntaxError(error, path) {
  if (!(error instanceof Error) || error.message !== 'command_failed'
    || typeof error.stderr !== 'string' || typeof path !== 'string'
    || !/^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.go$/.test(path)
    || path.split('/').some(part => part === '.' || part === '..')) return null;
  const first = error.stderr.split(/\r?\n/, 1)[0];
  const prefix = `panic: ${path}:`;
  if (!first.startsWith(prefix)) return null;
  const match = /^([1-9]\d*):([1-9]\d*): (.+)$/.exec(first.slice(prefix.length));
  if (!match || !Number.isSafeInteger(Number(match[1])) || !Number.isSafeInteger(Number(match[2]))) return null;
  return new GoSourceSyntaxError(path, Number(match[1]), Number(match[2]), match[3]);
}

const constraintReasons = new Set(['external-import', 'cgo-import', 'embedded-files', 'missing-local-package', 'invalid-build-tag']);
const relativeGoPath = path => typeof path === 'string'
  && /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.go$/.test(path)
  && !path.split('/').some(part => part === '.' || part === '..');

export function identifyGoCompilerSyntaxError({diagnostics, files, editPaths} = {}) {
  if (typeof diagnostics !== 'string' || Buffer.byteLength(diagnostics) > 12000
    || !Array.isArray(files) || !Array.isArray(editPaths) || editPaths.length === 0
    || !editPaths.every(path => relativeGoPath(path) && !path.endsWith('_test.go'))
    || new Set(editPaths).size !== editPaths.length) return null;
  const byPath = new Map();
  for (const file of files) {
    if (!file || typeof file.path !== 'string' || typeof file.content !== 'string' || byPath.has(file.path)) return null;
    byPath.set(file.path, file.content);
  }
  if (!editPaths.every(path => byPath.has(path))) return null;
  const allowed = new Set(editPaths);
  let first = null, header = false;
  for (const diagnostic of diagnostics.split(/\r?\n/)) {
    if (diagnostic === '') continue;
    if (diagnostic.startsWith('# ') && !header && !first) { header = true; continue; }
    const match = /^([^:\r\n]+):([1-9]\d*):([1-9]\d*): (syntax error: .+)$/.exec(diagnostic);
    if (!match) return null;
    const path = match[1].replace(/^\.\//, ''), line = Number(match[2]), column = Number(match[3]);
    if (!allowed.has(path) || !Number.isSafeInteger(line) || !Number.isSafeInteger(column)
      || first && first.path !== path) return null;
    const lines = byPath.get(path).split(/\r?\n/);
    if (line > lines.length || column > Buffer.byteLength(lines[line - 1]) + 1) return null;
    first ??= new GoSourceSyntaxError(path, line, column, match[4]);
  }
  return first;
}

export class GoSourceConstraintError extends Error {
  constructor(path, reason, description = reason) {
    if (!relativeGoPath(path) || !constraintReasons.has(reason) || typeof description !== 'string'
      || description.length === 0 || description.length > 4096 || /[\r\n]/.test(description)) {
      throw new TypeError('invalid_go_source_constraint');
    }
    super('go_source_constraint');
    this.name = 'GoSourceConstraintError';
    this.path = path;
    this.reason = reason;
    this.diagnostics = `${path}: ${description}`;
  }
}

export function identifyGoBuildConstraintError(error, path) {
  if (!(error instanceof Error) || error.message !== 'command_failed'
    || typeof error.stderr !== 'string' || !relativeGoPath(path)) return null;
  const first = error.stderr.split(/\r?\n/, 1)[0];
  const prefixes = [path, path.slice(path.lastIndexOf('/') + 1)]
    .map(name => `panic: ${name}: parsing //go:build line: `);
  const prefix = prefixes.find(value => first.startsWith(value));
  if (!prefix) return null;
  const description = first.slice(prefix.length);
  if (!description || description.length > 4096) return null;
  return new GoSourceConstraintError(path, 'invalid-build-tag', description);
}
