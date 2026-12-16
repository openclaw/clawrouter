const sourcePath = path => typeof path === 'string'
  && /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.go$/.test(path)
  && !path.endsWith('_test.go') && !path.split('/').some(part => part === '.' || part === '..');

export function goTypeMismatchRepairHint(input) {
  if (!input || typeof input !== 'object') return null;
  const { files, editPaths, diagnostics } = input;
  if (!Array.isArray(files) || files.length === 0 || files.length > 64
    || !Array.isArray(editPaths) || editPaths.length === 0 || editPaths.length > 64
    || !editPaths.every(sourcePath) || new Set(editPaths).size !== editPaths.length
    || typeof diagnostics !== 'string' || !diagnostics.trim() || Buffer.byteLength(diagnostics) > 12000) return null;
  const sources = new Map(); let bytes = 0;
  for (const file of files) {
    if (!file || typeof file.path !== 'string' || typeof file.content !== 'string'
      || sources.has(file.path) || Buffer.byteLength(file.content) > 256 * 1024) return null;
    bytes += Buffer.byteLength(file.content);
    if (bytes > 1024 * 1024) return null;
    sources.set(file.path, file.content);
  }
  if (editPaths.some(path => !sources.has(path))) return null;
  const allowed = new Set(editPaths), feedback = []; let path, header = false;
  for (const row of diagnostics.split(/\r?\n/)) {
    if (row === '') continue;
    if (row.startsWith('# ') && !header && feedback.length === 0) { header = true; continue; }
    const match = /^([^:\r\n]+):([1-9]\d*):([1-9]\d*): (cannot use .+ as .+ value in assignment|invalid argument: mismatched types .+ \(previous argument\) and .+)$/.exec(row);
    if (!match || feedback.length === 8) return null;
    const current = match[1].replace(/^\.\//, ''), line = Number(match[2]), column = Number(match[3]);
    if (!allowed.has(current) || path && path !== current
      || !Number.isSafeInteger(line) || !Number.isSafeInteger(column)) return null;
    const lines = sources.get(current).split(/\r?\n/);
    if (line > lines.length || column > Buffer.byteLength(lines[line - 1]) + 1) return null;
    path = current;
    feedback.push(`${path}:${line}:${column}: ${match[4]}`);
  }
  return feedback.length ? { path, feedback: feedback.join('\n') } : null;
}
