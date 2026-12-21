const properties = ['numerator', 'denominator', 'scale', 'direction'];
const directions = ['ascending','descending'];

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k));
}

function validPlan(plan, hasColumn) {
  return exactKeys(plan, properties) && directions.includes(plan.direction)
    && Number.isFinite(plan.scale) && plan.scale > 0
    && [plan.numerator,plan.denominator].every(key => key === null || (typeof key === 'string' && hasColumn(key)));
}

/** Interpret a reusable ratio or a single numeric column without sending any rows to the model. */
export async function requestMetricPlan({ model, instruction, columns, complete, unitOperand = 'null' }) {
  if (typeof model !== 'string' || !model.trim() || typeof instruction !== 'string' || !instruction.trim()
    || columns === null || typeof columns !== 'object' || Array.isArray(columns) || !Object.keys(columns).length
    || !Object.entries(columns).every(([k,v]) => k.trim() && typeof v === 'string' && v.trim()) || typeof complete !== 'function') {
    throw new TypeError('Supply a model, ranking instruction, numeric column descriptions and completion callback.');
  }
  if (unitOperand !== 'null' && unitOperand !== 'one') throw new TypeError('Unknown unit operand encoding.');
  const names = Object.keys(columns);
  const allowed = new Set(names);
  const unit = unitOperand === 'one' ? { type:'number', enum:[1] } : { type:'null' };
  const operand = { anyOf:[{ type:'string', enum:names },unit] };
  const shape = { type:'object', additionalProperties:false, required:[...properties], properties:{
    numerator:operand, denominator:operand, scale:{type:'number'}, direction:{type:'string',enum:[...directions]},
  } };
  const response = await complete({ model, messages:[
    { role:'system', content:'Translate the requested ranking into a reusable numeric rule. Compute scale times numerator divided by denominator. Each operand is a column name or ' + (unitOperand === 'one' ? 'the number 1' : 'null') + ' for the constant one. Use a positive numeric scale and the requested sort direction. If the supplied columns and this rule cannot express the instruction, set plan to null. Return the JSON object only.' },
    { role:'user', content:JSON.stringify({ instruction, columns }) },
  ], response_format:{ type:'json_schema', json_schema:{ name:'metric_plan', strict:true, schema:{
    type:'object', required:['plan'], additionalProperties:false, properties:{plan:{anyOf:[shape,{type:'null'}]}},
  } } } });
  const choice = response?.choices?.[0], message = choice?.message;
  if (response?.error != null || !Array.isArray(response?.choices) || response.choices.length !== 1 || choice?.finish_reason !== 'stop' || message?.role !== 'assistant' || message.refusal != null
    || message.function_call != null || (message.tool_calls != null && !(Array.isArray(message.tool_calls) && !message.tool_calls.length))
    || typeof message.content !== 'string') return { status:'unavailable' };
  let parsed;
  try { parsed = JSON.parse(message.content); } catch { return { status:'unavailable' }; }
  if (!exactKeys(parsed,['plan'])) return {status:'unavailable'};
  if (parsed.plan === null) return {status:'unsupported'};
  if (unitOperand === 'one' && exactKeys(parsed.plan, properties)) {
    for (const key of ['numerator','denominator']) {
      const value = parsed.plan[key];
      if (value === 1) parsed.plan[key] = null;
      else if (typeof value !== 'string' || !allowed.has(value)) return { status:'unavailable' };
    }
  }
  if (!validPlan(parsed.plan, key => allowed.has(key))) return {status:'unavailable'};
  return { status:'ready', plan:parsed.plan };
}

/** Compute on caller-owned rows. Ties are resolved by ascending string ID before the caller rounds for display. */
export function rankMetricRows(plan, rows, limit) {
  if (!validPlan(plan,k => k.trim().length > 0) || !Array.isArray(rows) || !Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('Supply a ratio plan, rows and a positive integer limit.');
  }
  const seen = new Set();
  const scored = Array.from(rows, row => {
    if (typeof row?.id !== 'string' || !row.id.trim() || seen.has(row.id)
      || !row.values || typeof row.values !== 'object' || Array.isArray(row.values)) {
      throw new TypeError('Each row needs a distinct string ID and numeric values.');
    }
    seen.add(row.id);
    const value = key => key === null ? 1 : Object.hasOwn(row.values,key) ? row.values[key] : undefined;
    const n = value(plan.numerator), d = value(plan.denominator);
    if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) throw new RangeError('Missing or invalid operand in row ' + row.id);
    const product = plan.scale * n;
    let score = product / d;
    if (n !== 0 && (!Number.isFinite(product) || Math.abs(product) < 2 ** -1022)) {
      // Scaling first can overflow or lose subnormal precision even when the ratio is ordinary.
      for (const [quotient, factor] of [[n / d, plan.scale], [plan.scale / d, n]]) {
        if (!Number.isFinite(quotient) || Math.abs(quotient) < 2 ** -1022) continue;
        const alternative = quotient * factor;
        if (Number.isFinite(alternative) && alternative !== 0) {
          score = alternative;
          break;
        }
      }
    }
    if (!Number.isFinite(score) || (n !== 0 && score === 0)) throw new RangeError('Unrepresentable metric in row ' + row.id);
    return {id:row.id, score};
  });
  const sign = plan.direction === 'ascending' ? 1 : -1;
  scored.sort((a,b) => sign * (a.score - b.score) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return scored.slice(0,limit);
}

/** Settle one table only when both interpretations agree at the caller's display precision. */
export function rankMetricAgreement(interpretations, rows, limit, fractionDigits) {
  if (!Array.isArray(interpretations) || interpretations.length !== 2
    || !Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 100) {
    throw new TypeError('Supply two interpretation results and a valid number of fraction digits.');
  }
  const [first, second] = interpretations;
  for (const result of [first, second]) {
    if (!['ready', 'unsupported', 'unavailable'].includes(result?.status)) {
      throw new TypeError('Invalid interpretation result.');
    }
  }
  if (first.status !== 'ready' || second.status !== 'ready') return { status: 'unresolved' };
  const display = result => rankMetricRows(result.plan, rows, limit)
    .map(({ id, score }) => ({ id, value: score.toFixed(fractionDigits) }));
  const a = display(first), b = display(second);
  if (!a.length || !a.every((row, i) => row.id === b[i].id && row.value === b[i].value)) {
    return { status: 'unresolved' };
  }
  return { status: 'agreed', rows: a };
}
