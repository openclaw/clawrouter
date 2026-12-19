import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {SourceDiscovery} from './fusion-source-discovery.mjs';

const scanner = fileURLToPath(new URL('./fusion-python-diagnostic-windows.py', import.meta.url));

/** Propose source selectors for a local benchmark. The caller assigns edit permissions. */
export function locatePythonDiagnostic({files, sourceRevision, readOnlyPaths = [], message, maxLines = 80, maxSelectedBytes = 65536}) {
  if (typeof message !== 'string' || !Number.isSafeInteger(maxLines) || maxLines < 1 || maxLines > 400) {
    throw new TypeError('invalid_python_diagnostic_options');
  }
  const discovery = new SourceDiscovery({files, sourceRevision, readOnlyPaths, maxSelectedBytes});
  const {sourceManifestSha256, sourcePolicySha256} = discovery.receipt();
  const binding = {sourceRevision, sourceManifestSha256, sourcePolicySha256};
  const sources = files.filter(file => file.path.endsWith('.py')).map(({path, content}) => ({path, content}));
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
