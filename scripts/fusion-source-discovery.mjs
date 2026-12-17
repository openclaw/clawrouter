import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {sourceReadPaths, sourceView} from './fusion-agent-benchmark.mjs';
import {anchoredSourceLines} from './fusion-anchored-edits.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const pathOK = path => typeof path === 'string' && path.length > 0 && path.length <= 512
  && !/[\\:\r\n\0]/.test(path) && path.split('/').every(part => part && !['.', '..', '.git'].includes(part));
const freeze = value => {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
};
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

/** Read-only discovery over a caller-verified base snapshot. No provider or executor. */
export class SourceDiscovery {
  #files; #byPath; #manifest; #readOnly; #policyHash; #revision; #trace = []; #closed = false; #limits;

  constructor({files, sourceRevision, readOnlyPaths = [], maxActions = 12, maxResultBytes = 16384, maxSelectedBytes = 65536, fitReadResults = false, caseSensitiveSearch = true, splitSelectionWindows = false}) {
    assert.ok(typeof sourceRevision === 'string' && /^[a-f0-9]{40}$/.test(sourceRevision), 'invalid_discovery_revision');
    assert.ok(Array.isArray(files) && files.length > 0 && files.length <= 10000, 'invalid_discovery_files');
    assert.ok(integer(maxActions, 1, 32) && integer(maxResultBytes, 1024, 65536)
      && integer(maxSelectedBytes, 1024, 256 * 1024) && typeof fitReadResults === 'boolean'
      && typeof caseSensitiveSearch === 'boolean' && typeof splitSelectionWindows === 'boolean', 'invalid_discovery_limits');
    let bytes = 0;
    this.#files = files.map(file => {
      assert.ok(record(file) && pathOK(file.path) && typeof file.content === 'string', 'invalid_discovery_file');
      bytes += Buffer.byteLength(file.content);
      assert.ok(bytes <= 128 * 1024 * 1024 && Buffer.byteLength(file.content) <= 1024 * 1024, 'discovery_source_limit');
      return {path: file.path, content: file.content, sha256: hash(file.content),
        totalLines: anchoredSourceLines(file.content).length};
    }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    this.#byPath = new Map(this.#files.map(file => [file.path, file]));
    assert.equal(this.#byPath.size, files.length, 'duplicate_discovery_path');
    assert.ok(Array.isArray(readOnlyPaths) && readOnlyPaths.length <= files.length
      && new Set(readOnlyPaths).size === readOnlyPaths.length
      && readOnlyPaths.every(path => this.#byPath.has(path)), 'invalid_discovery_readonly_policy');
    this.#readOnly = new Set(readOnlyPaths);
    this.#policyHash = hash(JSON.stringify([...readOnlyPaths].sort()));
    this.#revision = sourceRevision;
    this.#manifest = hash(JSON.stringify(this.#files.map(({path, sha256}) => ({path, sha256}))));
    this.#limits = {maxActions, maxResultBytes, maxSelectedBytes, fitReadResults, caseSensitiveSearch, splitSelectionWindows};
  }

  receipt() {
    return freeze({sourceRevision: this.#revision, sourceManifestSha256: this.#manifest, sourcePolicySha256: this.#policyHash,
      closed: this.#closed, actions: this.#trace.map(item => ({...item})),
      ...(this.#limits.fitReadResults ? {fitReadResults: true} : {}),
      ...(this.#limits.caseSensitiveSearch ? {} : {caseSensitiveSearch: false}),
      ...(this.#limits.splitSelectionWindows ? {splitSelectionWindows: true} : {})});
  }

  execute(request, {maxResultBytes = this.#limits.maxResultBytes} = {}) {
    assert.ok(integer(maxResultBytes, 1, this.#limits.maxResultBytes), 'invalid_discovery_result_limit');
    assert.ok(!this.#closed, 'discovery_closed');
    assert.ok(this.#trace.length < this.#limits.maxActions, 'discovery_action_limit');
    const trace = {action: 'invalid', ok: false};
    this.#trace.push(trace);
    let input;
    try { input = JSON.stringify(request); } catch { input = undefined; }
    assert.ok(typeof input === 'string' && Buffer.byteLength(input) <= 16384, 'invalid_discovery_request');
    trace.inputSha256 = hash(input);
    assert.ok(record(request) && ['list', 'search', 'read', 'select'].includes(request.action), 'invalid_discovery_action');
    trace.action = request.action;
    const keys = {
      list: ['action', 'prefix', 'offset', 'limit'], search: ['action', 'query', 'offset', 'limit', 'mode'],
      read: ['action', 'selectors', 'pageLines'], select: ['action', 'editPaths', 'readOnlyPaths', 'selectors'],
    };
    assert.ok(Object.keys(request).every(key => keys[request.action].includes(key)), 'invalid_discovery_fields');
    let output;
    if (request.action === 'list' || request.action === 'search') {
      const mode = request.mode === undefined ? 'files' : request.mode;
      assert.ok(mode === 'files' || mode === 'lines', 'invalid_discovery_search_mode');
      const offset = request.offset ?? 0, limit = request.limit ?? 25;
      assert.ok(integer(offset, 0, mode === 'lines' ? Number.MAX_SAFE_INTEGER - 100 : this.#files.length)
        && integer(limit, 1, 100), 'invalid_discovery_page');
      const prefix = request.prefix ?? '';
      assert.ok(typeof prefix === 'string' && (prefix === '' || pathOK(prefix.replace(/\/$/, ''))), 'invalid_discovery_prefix');
      if (request.action === 'search') assert.ok(typeof request.query === 'string' && request.query.length > 0
        && request.query.length <= 200 && !/[\r\n\0]/.test(request.query), 'invalid_discovery_query');
      const pattern = request.action === 'search' && !this.#limits.caseSensitiveSearch
        ? new RegExp(request.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu') : null;
      const matchIndex = value => pattern ? pattern.exec(value)?.index ?? -1 : value.indexOf(request.query);
      if (mode === 'lines') {
        const matches = [];
        let totalMatches = 0;
        for (const file of this.#files) {
          for (const [index, content] of anchoredSourceLines(file.content).entries()) {
            if (matchIndex(content) < 0) continue;
            if (totalMatches >= offset && matches.length < limit) matches.push({path: file.path,
              line: index + 1, totalLines: file.totalLines, content: content.replace(/\r?\n$/, ''),
              ...(this.#readOnly.has(file.path) ? {readOnly: true} : {})});
            totalMatches++;
          }
        }
        assert.ok(offset <= totalMatches, 'invalid_discovery_page');
        output = {matches, totalMatches, nextOffset: offset + limit < totalMatches ? offset + limit : null};
      } else {
        const matches = this.#files.filter(file => request.action === 'list'
          ? file.path.startsWith(prefix) : matchIndex(file.content) >= 0);
        output = {matches: matches.slice(offset, offset + limit).map(file => {
          const content = request.action === 'search' ? file.content : null;
          return {path: file.path, totalLines: file.totalLines,
            ...(this.#readOnly.has(file.path) ? {readOnly: true} : {}),
            ...(request.action === 'list' ? {bytes: Buffer.byteLength(file.content), sha256: file.sha256}
              : {line: content.slice(0, matchIndex(content)).split('\n').length})};
        }),
          nextOffset: offset + limit < matches.length ? offset + limit : null};
      }
    } else if (request.action === 'read') {
      const pageLines = request.pageLines ?? 100;
      assert.ok(integer(pageLines, 1, 400), 'invalid_discovery_page');
      const windows = this.#selectors(request.selectors);
      const render = count => ({views: sourceView(this.#files, request.selectors, '', count).map((view, i) => {
        const endLine = Math.min(windows[i].endLine, windows[i].startLine + count - 1);
        const truncated = endLine < windows[i].endLine;
        return {...view, ...(this.#readOnly.has(view.path) ? {readOnly: true} : {}),
          totalLines: this.#byPath.get(view.path).totalLines, truncated,
          ...(this.#limits.fitReadResults ? {endLine, ...(truncated ? {nextLine: endLine + 1} : {})} : {})};
      })});
      let count = pageLines;
      for (;;) {
        try {
          output = render(count);
          if (!this.#limits.fitReadResults || Buffer.byteLength(JSON.stringify(output)) <= maxResultBytes) break;
        } catch (error) {
          if (!this.#limits.fitReadResults || error?.message !== 'source_view_too_large') throw error;
        }
        assert.ok(count > 1, 'discovery_output_limit');
        count = Math.max(1, Math.floor(count / 2));
      }
    } else {
      const edits = request.editPaths, reads = request.readOnlyPaths ?? [];
      assert.ok(Array.isArray(edits) && edits.length > 0 && edits.length <= 8
        && Array.isArray(reads) && reads.length <= 12, 'invalid_discovery_selection');
      const paths = [...edits, ...reads];
      assert.ok(new Set(paths).size === paths.length && paths.every(path => this.#byPath.has(path)), 'invalid_discovery_selection');
      assert.ok(edits.every(path => !this.#readOnly.has(path)), 'discovery_readonly_path');
      const selectors = request.selectors ?? paths;
      const windows = this.#selectors(selectors, false);
      if (windows.length !== selectors.length) {
        trace.normalizedInputSha256 = hash(JSON.stringify({...request,
          selectors: windows.map(({path, startLine, endLine}) => `${path}:${startLine}-${endLine}`)}));
      }
      assert.ok(paths.every(path => windows.some(window => window.path === path))
        && windows.every(window => paths.includes(window.path)), 'invalid_discovery_selection');
      for (const path of paths) {
        const scoped = windows.filter(window => window.path === path).sort((a, b) => a.startLine - b.startLine);
        assert.ok(scoped.length <= 3 && scoped.every((window, i) => i === 0 || scoped[i - 1].endLine < window.startLine), 'invalid_discovery_windows');
      }
      const bytes = windows.reduce((sum, window) => sum + Buffer.byteLength(anchoredSourceLines(this.#byPath.get(window.path).content)
        .slice(window.startLine - 1, window.endLine).join('')), 0);
      assert.ok(bytes <= this.#limits.maxSelectedBytes, 'discovery_selection_limit');
      output = {sourceRevision: this.#revision, sourceManifestSha256: this.#manifest, sourcePolicySha256: this.#policyHash,
        editPaths: [...edits], readOnlyPaths: [...reads], sourceWindows: windows,
        sourceHashes: Object.fromEntries(paths.map(path => [path, this.#byPath.get(path).sha256]))};
    }
    const encoded = JSON.stringify(output);
    assert.ok(Buffer.byteLength(encoded) <= maxResultBytes, 'discovery_output_limit');
    trace.ok = true; trace.outputSha256 = hash(encoded);
    if (request.action === 'select') this.#closed = true;
    return freeze(output);
  }

  #selectors(selectors, read = true) {
    assert.ok(Array.isArray(selectors) && selectors.length > 0 && selectors.length <= 24
      && new Set(selectors).size === selectors.length, 'invalid_discovery_selectors');
    try {
      if (read) sourceReadPaths(selectors);
      const windows = selectors.flatMap(selector => {
        assert.ok(typeof selector === 'string', 'invalid_discovery_selectors');
        const [path, range, extra] = selector.split(':');
        const file = this.#byPath.get(path);
        assert.ok(file && extra === undefined, 'invalid_discovery_selectors');
        const total = file.totalLines, match = range?.match(/^(\d+)-(\d+)$/);
        assert.ok(total > 0, 'empty_discovery_source');
        assert.ok(range === undefined || match, 'invalid_discovery_selectors');
        const startLine = match ? Number(match[1]) : 1, endLine = match ? Number(match[2]) : total;
        assert.ok(integer(startLine, 1, total) && integer(endLine, startLine, total)
          && (!match || endLine - startLine < 400 || (!read && this.#limits.splitSelectionWindows)), 'invalid_discovery_selectors');
        if (!match || read || !this.#limits.splitSelectionWindows) return [{path, startLine, endLine}];
        assert.ok(endLine - startLine < 1200, 'invalid_discovery_windows');
        return Array.from({length: Math.ceil((endLine - startLine + 1) / 400)}, (_, index) => ({
          path, startLine: startLine + index * 400, endLine: Math.min(endLine, startLine + (index + 1) * 400 - 1),
        }));
      });
      assert.ok(windows.length <= 24, 'invalid_discovery_selectors');
      return windows;
    } catch (error) {
      if (error?.message === 'invalid_discovery_selectors') {
        const hints = new Map();
        for (const selector of selectors) {
          if (typeof selector !== 'string') continue;
          const path = (selector.startsWith('path:') ? selector.slice(5) : selector).split(':')[0];
          const file = this.#byPath.get(path);
          if (file?.totalLines && hints.size < 3) hints.set(path, {path, totalLines: file.totalLines,
            readOnly: this.#readOnly.has(path)});
        }
        error.selectorHints = freeze([...hints.values()]);
      }
      throw error;
    }
  }
}
