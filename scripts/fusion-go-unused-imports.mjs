import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const safePath = path => typeof path === 'string'
  && /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.go$/.test(path)
  && !path.split('/').some(part => part === '.' || part === '..');

// Go comments and literals can contain lines that look exactly like imports.
const goCommentsAndLiterals = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|`[^`]*(?:`|$)|"(?:\\[^\n]|[^"\\\n])*"|'(?:\\[^\n]|[^'\\\n])*'/g;

function isQuotedToken(source, offset, quoted) {
  for (const token of source.matchAll(goCommentsAndLiterals)) {
    if (token.index >= offset) return token.index === offset && token[0] === quoted;
  }
  return false;
}

function importLine(source, lines, index, path, column) {
  const text = lines[index], quoted = JSON.stringify(path);
  if (Buffer.from(text).indexOf(quoted) + 1 !== column) return false;
  const offset = lines.slice(0, index).reduce((start, line) => start + line.length + 1, text.indexOf(quoted));
  if (!isQuotedToken(source, offset, quoted)) return false;
  if (text.trim() === 'import ' + quoted) return true;
  if (text.trim() !== quoted) return false;
  for (let before = index - 1; before >= 0; before--) {
    const line = lines[before].trim();
    if (/^import\s*\($/.test(line)) return true;
    if (line !== '' && !line.startsWith('//') && !/^"[A-Za-z0-9_./-]+"$/.test(line)) return false;
  }
  return false;
}

/** Use trusted compiler diagnostics only. Recompile and test every proposed correction. */
export function repairGoUnusedImports({ files, editPaths, diagnostics }) {
  if (!Array.isArray(files) || !Array.isArray(editPaths) || !editPaths.length
    || !editPaths.every(safePath) || typeof diagnostics !== 'string'
    || Buffer.byteLength(diagnostics) > 16384) return null;
  const allowed = new Set(editPaths), sources = new Map(), removals = new Map(), edits = [];
  for (const file of files) {
    if (!file || !safePath(file.path) || typeof file.content !== 'string' || sources.has(file.path)) return null;
    sources.set(file.path, file);
  }
  for (const message of diagnostics.split('\n')) {
    if (message === '' || message.startsWith('# ')) continue;
    const match = /^([^:\r\n]+):([1-9]\d*):([1-9]\d*): "([A-Za-z0-9_./-]+)" imported and not used$/.exec(message);
    if (!match) return null;
    const path = match[1].replace(/^\.\//, ''), line = Number(match[2]), column = Number(match[3]), importPath = match[4];
    if (!allowed.has(path) || !sources.has(path) || !Number.isSafeInteger(line)
      || !Number.isSafeInteger(column) || edits.length >= 8) return null;
    const source = sources.get(path).content;
    const lines = source.split('\n');
    if (line > lines.length || !importLine(source, lines, line - 1, importPath, column)) return null;
    if (!removals.has(path)) removals.set(path, new Set());
    if (removals.get(path).has(line)) return null;
    removals.get(path).add(line); edits.push({ path, line, column, importPath });
  }
  if (!edits.length) return null;
  const corrected = files.map(file => ({ ...file, content: removals.has(file.path)
    ? file.content.split('\n').filter((_, index) => !removals.get(file.path).has(index + 1)).join('\n') : file.content }));
  return { files: corrected, edits, provenance: corrected.filter(file => removals.has(file.path)).map(file => ({
    path: file.path, beforeSha256: digest(sources.get(file.path).content), afterSha256: digest(file.content),
  })) };
}
