import {qualify} from '../witness.mjs';

export function qualifyControl(proposals) {
  if (!Array.isArray(proposals) || proposals.length > 3) return [];
  const admitted = [];
  for (const row of proposals) {
    let qualified;
    if (row?.entry === 'cliNoBump') {
      const validStable = qualify('release', [{...row, entry: 'root', expected: null}]);
      if (!validStable.length || row.expected !== 'rejected') continue;
      qualified = {...validStable[0], entry: 'cliNoBump', expected: 'rejected'};
    } else {
      [qualified] = qualify('release', [row]);
    }
    if (qualified && !admitted.some(c => c.entry === qualified.entry && c.version === qualified.version &&
        c.level === qualified.level)) admitted.push(qualified);
  }
  return admitted;
}
