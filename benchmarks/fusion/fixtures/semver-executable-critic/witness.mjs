const levels = ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease'];
const truncationEntries = ['root', 'direct', 'rootObject', 'directObject'];
const releaseEntries = ['root', 'direct', 'rootObject', 'instance', 'cli', 'cliLong', 'help'];
const versionPattern = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:-(alpha|beta|rc)(\.\d{1,2})?)?(?:\+([a-z][a-z0-9]{0,12}))?$/;

export const witnessContract = {
  truncate: {entries: truncationEntries, levels},
  release: {entries: releaseEntries, levels: ['release']},
  versions: 'Canonical M.m.p with components 0..999; optional -alpha, -beta or -rc with optional .0 through .99, and optional + followed by a lowercase letter and up to 12 lowercase letters/digits. No zero padding.',
  expected: 'A version string, JSON null for an invalid functional increment, !Error for a rejected instance increment, or listed for CLI help. On a release CLI call use a prerelease input. Use the canonical version 1.0.0 for a help check.',
};

export function qualify(task, proposals) {
  const contract = witnessContract[task];
  const qualified = [];
  if (!Array.isArray(proposals) || proposals.length > 3) return qualified;
  const seen = new Set();
  for (const row of proposals) {
    if (!row || typeof row.version !== 'string' || row.version.length > 80 ||
        !contract.entries.includes(row.entry) || !contract.levels.includes(row.level)) continue;
    const match = versionPattern.exec(row.version);
    if (!match || match[0] !== row.version || [match[1], match[2], match[3], match[5]?.slice(1) ?? '0']
      .some(n => n.length > 1 && n.startsWith('0'))) continue;
    const [, major, minor, patch, pre, suffix] = match;
    const base = [major, minor, patch].join('.');
    let expected;
    if (task === 'truncate') {
      if (row.level.startsWith('pre')) expected = base + (pre ? '-' + pre + (suffix ?? '') : '');
      else expected = [major, row.level === 'major' ? '0' : minor, row.level === 'patch' ? patch : '0'].join('.');
    } else if (row.entry === 'help') {
      if (row.version !== '1.0.0') continue;
      expected = 'listed';
    } else if (pre) expected = base;
    else if (row.entry === 'cli' || row.entry === 'cliLong') continue;
    else expected = row.entry === 'instance' ? '!Error' : null;
    const key = JSON.stringify([row.entry, row.version, row.level]);
    if (row.expected === expected && !seen.has(key)) {
      qualified.push({entry: row.entry, version: row.version, level: row.level, expected});
      seen.add(key);
    }
  }
  return qualified;
}

export function selectRevision(draft, revision) {
  const count = draft.observed.length;
  if (count === 0 || revision.observed.length !== count || draft.repeat.length !== count ||
      revision.repeat.length !== count) return false;
  return revision.regression && revision.publicPass && draft.observed.includes(false) &&
    draft.observed.every((pass, i) => pass === draft.repeat[i] && draft.actual[i] === draft.repeatActual[i]) &&
    revision.observed.every((pass, i) => pass === true && revision.repeat[i] === true);
}
