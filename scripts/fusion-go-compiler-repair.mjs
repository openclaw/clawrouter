import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const sourcePath = path => typeof path === 'string'
  && /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.go$/.test(path)
  && !path.endsWith('_test.go') && !path.split('/').some(part => part === '.' || part === '..');

/** Propose a narrowly scoped candidate correction; callers must compile and test it. */
export function repairGoRedeclaration({ files, editPaths, diagnostics }) {
  if (!Array.isArray(files) || !Array.isArray(editPaths) || !editPaths.length
    || !editPaths.every(sourcePath) || typeof diagnostics !== 'string'
    || Buffer.byteLength(diagnostics) > 16384) return null;
  const allowed = new Set(editPaths), byPath = new Map();
  for (const file of files) {
    if (!file || typeof file.path !== 'string' || typeof file.content !== 'string' || byPath.has(file.path)) return null;
    byPath.set(file.path, file);
  }
  const changes = [], seen = new Map(), lines = new Map();
  for (const message of diagnostics.split('\n')) {
    if (message === '' || message.startsWith('# ')) continue;
    const match = message.match(/^([^:\r\n]+):([1-9]\d*):([1-9]\d*): no new variables on left side of :=$/);
    if (!match) return null;
    const [, diagnosticPath, lineText, columnText] = match;
    const path = diagnosticPath.replace(/^\.\//, '');
    const line = Number(lineText), column = Number(columnText);
    if (!allowed.has(path) || !byPath.has(path) || !Number.isSafeInteger(line)
      || !Number.isSafeInteger(column)) return null;
    const location = `${path}:${line}`;
    // A package can be compiled again by dependent test packages.
    if (seen.has(location)) {
      if (seen.get(location) !== column) return null;
      continue;
    }
    if (changes.length === 8) return null;
    if (!lines.has(path)) lines.set(path, byPath.get(path).content.split('\n'));
    const sourceLines = lines.get(path);
    if (line > sourceLines.length) return null;
    const bytes = Buffer.from(sourceLines[line - 1]);
    if (bytes[column - 1] !== 58 || bytes[column] !== 61) return null;
    const lhs = bytes.subarray(0, column - 1).toString().match(/^[\t ]*([A-Za-z_][A-Za-z0-9_]*)[\t ]*$/);
    if (!lhs || lhs[1] === '_') return null;
    sourceLines[line - 1] = Buffer.concat([bytes.subarray(0, column - 1), bytes.subarray(column)]).toString();
    seen.set(location, column); changes.push({ path, line, column });
  }
  if (!changes.length) return null;
  return {
    files: files.map(file => lines.has(file.path) ? { ...file, content: lines.get(file.path).join('\n') } : { ...file }),
    edits: changes,
    provenance: [...lines].map(([path, sourceLines]) => ({ path,
      beforeSha256: digest(byPath.get(path).content), afterSha256: digest(sourceLines.join('\n')) })),
  };
}
