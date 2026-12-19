import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {anchoredSourceLines} from './fusion-anchored-edits.mjs';
import {SourceDiscovery} from './fusion-source-discovery.mjs';

const scanner = fileURLToPath(new URL('./fusion-python-diagnostic-windows.py', import.meta.url));

function tracebackWindows(sources, frames, maxLines, maxBytes) {
  if (!Array.isArray(frames) || frames.length > 1024 || Array.from(frames).some(frame =>
    !frame || typeof frame.path !== 'string' || !Number.isSafeInteger(frame.line) || frame.line < 1)) {
    throw new TypeError('invalid_python_traceback_frames');
  }
  const byPath = new Map(sources.map(file => [file.path, file]));
  const files = new Map(), anchors = [];
  let linesLeft = maxLines, bytesLeft = maxBytes;
  function include(file, line) {
    if (line < 1 || line > file.lines.length) return false;
    if (file.selected.has(line)) return true;
    const bytes = Buffer.byteLength(file.lines[line - 1]);
    if (!linesLeft || bytes > bytesLeft) return false;
    file.selected.add(line);
    linesLeft--;
    bytesLeft -= bytes;
    return true;
  }
  for (let i = frames.length - 1; i >= 0 && anchors.length < 3; i--) {
    const {path, line} = frames[i], source = byPath.get(path);
    if (!source) continue;
    if (!files.has(path)) {
      if (/\r(?!\n)/.test(source.content)) return {reason: 'unsupported_line_endings', selectors: []};
      files.set(path, {lines: anchoredSourceLines(source.content), selected: new Set()});
    }
    const file = files.get(path);
    if (line > file.lines.length) return {reason: 'frame_out_of_range', selectors: []};
    if (file.selected.has(line)) continue;
    if (!include(file, line)) return {reason: linesLeft ? 'byte_budget' : 'line_budget', selectors: []};
    anchors.push({file, start: line, end: line});
  }
  if (!anchors.length) return null;

  let grew;
  do {
    grew = false;
    for (const anchor of anchors) {
      if (include(anchor.file, anchor.end + 1)) { anchor.end++; grew = true; }
    }
    for (const anchor of anchors) {
      if (include(anchor.file, anchor.start - 1)) { anchor.start--; grew = true; }
    }
  } while (grew && linesLeft);

  const selectors = [], sourceHashes = {};
  for (const [path, file] of files) {
    const lines = [...file.selected].sort((a, b) => a - b);
    for (let i = 0; i < lines.length; i++) {
      const start = lines[i];
      while (lines[i + 1] === lines[i] + 1) i++;
      selectors.push(`${path}:${start}-${lines[i]}`);
    }
    sourceHashes[path] = createHash('sha256').update(byPath.get(path).content).digest('hex');
  }
  const paths = [...files.keys()];
  return {reason: 'matched', evidence: 'traceback', paths, sourceHashes, selectors,
    ...(paths.length === 1 ? {path: paths[0], sourceSha256: sourceHashes[paths[0]]} : {})};
}

/** Propose source selectors for a local benchmark. The caller assigns edit permissions. */
export function locatePythonDiagnostic({files, sourceRevision, readOnlyPaths = [], message, frames, maxLines = 80, maxSelectedBytes = 65536}) {
  if (typeof message !== 'string' || !Number.isSafeInteger(maxLines) || maxLines < 1 || maxLines > 400) {
    throw new TypeError('invalid_python_diagnostic_options');
  }
  const discovery = new SourceDiscovery({files, sourceRevision, readOnlyPaths, maxSelectedBytes});
  const {sourceManifestSha256, sourcePolicySha256} = discovery.receipt();
  const binding = {sourceRevision, sourceManifestSha256, sourcePolicySha256};
  const sources = files.filter(file => file.path.endsWith('.py')).map(({path, content}) => ({path, content}));
  if (frames !== undefined) {
    const located = tracebackWindows(sources, frames, maxLines, maxSelectedBytes);
    if (located !== null) return {...binding, ...located};
  }
  if (!message.trim() || !sources.length) return {...binding, reason: 'no_match', selectors: []};

  const child = spawnSync('python3', ['-I', '-B', scanner], {
    input: JSON.stringify({files: sources, message, maxLines, maxSelectedBytes}), encoding: 'utf8',
    maxBuffer: 65536, timeout: 30000,
  });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error('python_diagnostic_scanner_failed');
  const result = JSON.parse(child.stdout);
  if (result.reason !== 'matched') return {...binding, reason: result.reason, selectors: []};
  const file = sources.find(source => source.path === result.path);
  const selectors = result.windows.map(([start, end]) => `${file.path}:${start}-${end}`);
  return {...binding, reason: 'matched', path: file.path,
    sourceSha256: createHash('sha256').update(file.content).digest('hex'), selectors};
}
