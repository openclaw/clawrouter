import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {posix} from 'node:path';

const hash = value => createHash('sha256').update(value).digest('hex');
const start = char => char !== undefined && /^[\p{L}_]$/u.test(char);
const identifier = value => typeof value === 'string' && value.length > 0 && start(String.fromCodePoint(value.codePointAt(0)));
const part = char => char !== undefined && /^[\p{L}\p{Nd}_]$/u.test(char);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sourcePath = path => typeof path === 'string' && path.length > 0 && path.length <= 1024
  && !/^\/|^[A-Za-z]:|[\\\0\r\n]/.test(path) && path.split('/').every(p => p && p !== '.' && p !== '..');
const production = path => path.endsWith('.go') && !path.endsWith('_test.go')
  && !path.split('/').some(p => ['vendor', 'test', 'tests', 'testdata', 'fixtures'].includes(p));

function lex(source) {
  const tokens = []; let index = 0, line = 1;
  while (index < source.length) {
    const char = String.fromCodePoint(source.codePointAt(index));
    if (/\s/u.test(char)) { if (char === '\n') line++; index += char.length; continue; }
    if (source.startsWith('//', index)) { const end = source.indexOf('\n', index); index = end < 0 ? source.length : end; continue; }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2); if (end < 0) return null;
      line += source.slice(index, end + 2).split('\n').length - 1; index = end + 2; continue;
    }
    if (['"', "'", '`'].includes(char)) {
      const quote = char; let closed = false; index++;
      while (index < source.length) {
        const value = source[index++];
        if (value === quote) { closed = true; break; }
        if (value === '\n') { if (quote !== '`') return null; line++; }
        if (value === '\\' && quote !== '`') index++;
      }
      if (!closed) return null;
      tokens.push({value: '<literal>', line});
      if (tokens.length > 65536) return null;
      continue;
    }
    if (start(char)) {
      const from = index; index += char.length;
      while (index < source.length) {
        const next = String.fromCodePoint(source.codePointAt(index)); if (!part(next)) break; index += next.length;
      }
      tokens.push({value: source.slice(from, index), line});
    } else {
      const value = source.startsWith(':=', index) ? ':=' : char;
      tokens.push({value, line}); index += value.length;
    }
    if (tokens.length > 65536) return null;
  }
  return tokens;
}

function receiverHeader(tokens, index) {
  if (tokens[index + 1]?.value !== '(' || !identifier(tokens[index + 2]?.value)) return null;
  const typeIndex = index + (tokens[index + 3]?.value === '*' ? 4 : 3);
  if (!identifier(tokens[typeIndex]?.value) || tokens[typeIndex + 1]?.value !== ')'
    || !identifier(tokens[typeIndex + 2]?.value) || tokens[typeIndex + 3]?.value !== '(') return null;
  return {name: tokens[index + 2].value, type: tokens[typeIndex].value, nameIndex: index + 2, typeIndex,
    key: `${tokens[typeIndex].value}.${tokens[typeIndex + 2].value}`, shadowed: false, calls: new Set()};
}

function inspect(content) {
  const tokens = lex(content);
  if (!tokens || tokens[0]?.value !== 'package' || !identifier(tokens[1]?.value)) return null;
  const definitions = [], calls = new Set(), shadowed = new Set(), signature = new Set(), methods = [];
  let depth = 0, work = 0, pendingMethod = null, activeMethod = null;
  const spend = () => ++work <= tokens.length * 8 + 1024;
  const bind = name => {
    shadowed.add(name);
    if (activeMethod?.name === name) activeMethod.shadowed = true;
  };
  for (let i = 0; i < tokens.length; i++) {
    if (!spend()) return null;
    const {value, line} = tokens[i];
    if (value === 'func') {
      if (depth === 0 && identifier(tokens[i + 1]?.value)) definitions.push(tokens[i + 1].value);
      const method = depth === 0 ? receiverHeader(tokens, i) : null;
      let parens = 0, j = i + 1, complexHeader = false;
      for (; j < tokens.length && tokens[j].value !== '{'; j++) {
        if (!spend()) return null;
        if (parens <= 0 && ([';', '}'].includes(tokens[j].value) || j > i + 1 && tokens[j].line > tokens[j - 1].line)) break;
        signature.add(j);
        if (['struct', 'interface'].includes(tokens[j].value)) complexHeader = true;
        if (tokens[j].value === '(') parens++;
        if (parens > 0 && identifier(tokens[j].value)) {
          bind(tokens[j].value);
          if (method && j !== method.nameIndex && j !== method.typeIndex && tokens[j].value === method.name) method.shadowed = true;
        }
        if (tokens[j].value === ')') { parens--; if (parens < 0) break; }
      }
      if (activeMethod && (complexHeader || parens !== 0)) activeMethod.shadowed = true;
      if (method && !complexHeader && parens === 0 && tokens[j]?.value === '{') {
        definitions.push(method.key);
        pendingMethod = {...method, bodyIndex: j};
      }
    }
    if (['var', 'const', 'type'].includes(value)) {
      const grouped = tokens[i + 1]?.value === '('; let parens = 0;
      for (let j = i + 1; j < tokens.length; j++) {
        if (!spend()) return null;
        if (grouped) {
          if (tokens[j].value === '(') parens++;
          if (tokens[j].value === ')' && --parens === 0) break;
        } else if (tokens[j].line !== line || ['=', ';', '{'].includes(tokens[j].value)) break;
        if (identifier(tokens[j].value)) bind(tokens[j].value);
      }
    }
    if (value === ':=') {
      for (let j = i - 1; j >= 0 && (identifier(tokens[j].value) || tokens[j].value === ','); j--) {
        if (!spend()) return null;
        if (identifier(tokens[j].value)) bind(tokens[j].value);
      }
    }
    if (!signature.has(i) && identifier(value) && tokens[i + 1]?.value === '(' && !['.', 'func'].includes(tokens[i - 1]?.value)) calls.add(value);
    if (activeMethod && value === activeMethod.name && !signature.has(i) && tokens[i - 1]?.value !== '.'
      && tokens[i + 1]?.value === '.' && identifier(tokens[i + 2]?.value) && tokens[i + 3]?.value === '(') {
      activeMethod.calls.add(`${activeMethod.type}.${tokens[i + 2].value}`);
    }
    if (value === '{') {
      if (depth === 0 && pendingMethod?.bodyIndex === i) { activeMethod = pendingMethod; pendingMethod = null; }
      depth++;
    }
    if (value === '}') {
      if (depth === 1 && activeMethod) { methods.push(activeMethod); activeMethod = null; }
      depth--;
    }
    if (depth < 0) return null;
  }
  const boundMethods = new Set();
  for (const method of methods) for (const name of method.calls) {
    calls.add(name);
    if (method.shadowed) shadowed.add(name);
    else boundMethods.add(name);
  }
  for (const name of boundMethods) shadowed.delete(name);
  return depth === 0 ? {packageName: tokens[1].value, definitions, calls, shadowed} : null;
}

function snapshot(files, limit) {
  assert(Array.isArray(files) && files.length <= limit, 'invalid_go_context_files');
  const result = new Map(); let size = 0;
  for (const file of files) {
    assert(sourcePath(file?.path) && typeof file.content === 'string' && !result.has(file.path)
      && Buffer.byteLength(file.content) <= 262144 && Buffer.from(file.content).toString('utf8') === file.content, 'invalid_go_context_file');
    size += Buffer.byteLength(file.content); assert(size <= 33554432, 'go_context_repository_limit');
    result.set(file.path, {path: file.path, content: file.content});
  }
  return result;
}

export function validateGoContextInventory(files) {
  const repository = snapshot(files, 4096), directories = new Map();
  for (const file of repository.values()) {
    if (!production(file.path)) continue;
    const key = posix.dirname(file.path), entry = directories.get(key) ?? {files: 0, bytes: 0};
    entry.files++; entry.bytes += Buffer.byteLength(file.content);
    directories.set(key, entry);
  }
  const largestSelection = key => [...directories.values()].map(entry => entry[key])
    .sort((a, b) => b - a).slice(0, 8).reduce((sum, value) => sum + value, 0);
  assert(largestSelection('files') <= 256 && largestSelection('bytes') <= 8388608, 'go_context_package_limit');
}

export function goDependencyContext({repositoryFiles, originals, files, contextFiles = [], maxFiles = 32, maxBytes = 524288}) {
  assert(Number.isSafeInteger(maxFiles) && maxFiles >= 0 && maxFiles <= 32
    && Number.isSafeInteger(maxBytes) && maxBytes >= 0 && maxBytes <= 524288, 'invalid_go_context_limits');
  const repository = snapshot(repositoryFiles, 4096), base = snapshot(originals, 8), candidate = snapshot(files, 8), context = snapshot(contextFiles, 32);
  assert(base.size > 0 && base.size === candidate.size, 'go_context_candidate_mismatch');
  for (const [path, file] of base) {
    assert(repository.get(path)?.content === file.content && candidate.has(path), 'go_context_original_mismatch');
  }
  let bytes = [...context.values()].reduce((n, f) => n + Buffer.byteLength(f.content), 0);
  assert(context.size <= maxFiles && bytes <= maxBytes, 'go_context_existing_limit');
  for (const path of context.keys()) assert(repository.has(path) && !base.has(path), 'go_context_existing_mismatch');
  const indexed = new Map(), parsed = new Map(), directories = new Set([...base.keys()].map(path => posix.dirname(path)));
  let packageBytes = 0, packageFiles = 0;
  for (const file of repository.values()) {
    if (!production(file.path) || !directories.has(posix.dirname(file.path))) continue;
    packageBytes += Buffer.byteLength(file.content); packageFiles++;
    assert(packageBytes <= 8388608 && packageFiles <= 256, 'go_context_package_limit');
    const value = inspect(file.content); if (!value) continue; parsed.set(file.path, value);
    for (const name of value.definitions) {
      const key = `${posix.dirname(file.path)}\0${value.packageName}\0${name}`;
      const rows = indexed.get(key) ?? []; rows.push(file.path); indexed.set(key, rows);
      assert(indexed.size <= 8192, 'go_context_symbol_limit');
    }
  }
  const matches = new Map(), unresolved = new Map();
  for (const file of candidate.values()) {
    if (!production(file.path)) continue;
    const value = inspect(file.content), prior = parsed.get(file.path);
    if (!value || !prior || value.packageName !== prior.packageName) { unresolved.set(file.path, {path: file.path, reason: 'unparsed-candidate'}); continue; }
    for (const name of value.calls) {
      const paths = indexed.get(`${posix.dirname(file.path)}\0${value.packageName}\0${name}`);
      if (!paths) continue;
      if (paths.length !== 1 || value.shadowed.has(name)) {
        unresolved.set(`${file.path}\0${name}`, {path: file.path, name, reason: paths.length !== 1 ? 'ambiguous-definition' : 'possible-shadowing'}); continue;
      }
      const path = paths[0]; if (base.has(path) || context.has(path)) continue;
      const names = matches.get(path) ?? new Set(); names.add(name); matches.set(path, names);
    }
  }
  const ranked = [...matches].sort((a, b) => b[1].size - a[1].size || compare(a[0], b[0]));
  const added = [], omitted = [];
  for (const [path, names] of ranked) {
    const file = repository.get(path), size = Buffer.byteLength(file.content);
    if (context.size + added.length >= maxFiles || bytes + size > maxBytes) {
      omitted.push({path, reason: context.size + added.length >= maxFiles ? 'file-limit' : 'byte-limit'}); continue;
    }
    bytes += size;
    added.push({path, content: file.content, sha256: hash(file.content), matchedNames: [...names].sort(compare)});
  }
  return {contextFiles: [...context.values(), ...added.map(({path, content}) => ({path, content}))],
    added, omitted, unresolved: [...unresolved.values()].slice(0, 256), unresolvedCount: unresolved.size, bytes, exhaustive: false,
    basis: 'one-hop lexical calls and named enclosing receivers; general bindings and build constraints are not resolved'};
}
