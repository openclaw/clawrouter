function identifier(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function selectComparisonPassages({ rankings, subjects, passageSubjects, limit }) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('invalid passage limit');
  if (!Array.isArray(subjects) || !subjects.length || !Array.from(subjects).every(identifier)
      || new Set(subjects).size !== subjects.length) throw new TypeError('invalid comparison subjects');
  if (!Array.isArray(rankings) || !rankings.length
      || !Array.from(rankings).every(row => Array.isArray(row) && Array.from(row).every(identifier))) {
    throw new TypeError('invalid passage rankings');
  }
  if (!passageSubjects || ![Object.prototype, null].includes(Object.getPrototypeOf(passageSubjects))) {
    throw new TypeError('invalid passage subjects');
  }
  const requested = new Set(subjects);
  const labels = new Map(Object.entries(passageSubjects));
  for (const [id, subject] of labels) {
    if (!identifier(id) || !requested.has(subject)) throw new TypeError('unknown comparison subject');
  }

  const ranked = new Set();
  const depth = rankings.reduce((longest, row) => Math.max(longest, row.length), 0);
  for (let i = 0; i < depth; i++) {
    for (const row of rankings) {
      if (i < row.length) ranked.add(row[i]);
    }
  }

  const chosen = new Set();
  const represented = new Set();
  for (const id of ranked) {
    const subject = labels.get(id);
    if (subject !== undefined && !represented.has(subject)) {
      represented.add(subject);
      chosen.add(id);
      if (chosen.size === limit) break;
    }
  }
  for (const id of ranked) {
    if (chosen.size === limit) break;
    chosen.add(id);
  }
  const order = [...ranked];
  return {
    roundRobin: order.slice(0, limit),
    selected: order.filter(id => chosen.has(id)),
    missingSubjects: subjects.filter(subject => !represented.has(subject)),
  };
}
