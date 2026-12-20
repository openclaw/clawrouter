function identifier(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function indexSubjects(records, allowUnknown) {
  if (!Array.isArray(records)) throw new TypeError('expected an array of declarations');
  const result = new Map();
  for (const record of records) {
    if (!record || !identifier(record.id) || result.has(record.id)
        || !(identifier(record.subject) || (allowUnknown && record.subject === null))) {
      throw new TypeError('invalid or duplicate subject declaration');
    }
    result.set(record.id, record.subject);
  }
  return result;
}

export function bindComparisonCitations({ fields, spans, selections }) {
  const requested = indexSubjects(fields, false);
  const shown = indexSubjects(spans, true);
  if (!Array.isArray(selections)) throw new TypeError('expected an array of selections');
  const answers = new Map();
  for (const row of selections) {
    if (!requested.has(row?.fieldId)) continue;
    answers.set(row.fieldId, answers.has(row.fieldId)
      ? { status: 'duplicate', spanId: null }
      : bindSelection(row.spanId, requested.get(row.fieldId), shown));
  }
  return Array.from(requested.keys(), fieldId => ({
    fieldId, ...(answers.get(fieldId) ?? { status: 'missing', spanId: null }),
  }));
}

function bindSelection(spanId, subject, shown) {
  if (spanId === '') return { status: 'abstained', spanId: null };
  if (!identifier(spanId) || !shown.has(spanId)) return { status: 'unavailable', spanId: null };
  const owner = shown.get(spanId);
  if (owner === null) return { status: 'unknown-subject', spanId: null };
  if (owner !== subject) return { status: 'different-subject', spanId: null };
  return { status: 'bound', spanId };
}
