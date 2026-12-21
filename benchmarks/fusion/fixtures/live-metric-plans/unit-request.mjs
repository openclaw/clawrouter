import assert from 'node:assert/strict';
import { requestMetricPlan } from '../../../../scripts/fusion-ranked-metric.mjs';

/** Replay the alternative operand encoding without changing the public request format. */
export function requestUnitComparison({ unitOperand, complete, ...options }) {
  if (unitOperand === 'null') return requestMetricPlan({ ...options, complete });
  assert.equal(unitOperand, 'one');
  return requestMetricPlan({ ...options, async complete(body) {
    const instruction = body.messages[0];
    const phrase = 'column name or null for the constant one';
    assert.ok(instruction.content.includes(phrase));
    instruction.content = instruction.content.replace(phrase, 'column name or the number 1 for the constant one');
    const fields = body.response_format.json_schema.schema.properties.plan.anyOf[0].properties;
    for (const key of ['numerator','denominator']) fields[key].anyOf[1] = { type: 'number', enum: [1] };
    const response = await complete(body);
    if (!Array.isArray(response?.choices) || response.choices.length !== 1) return response;
    const choice = response.choices[0];
    if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') return response;
    let value;
    try { value = JSON.parse(choice.message.content); } catch { return response; }
    if (!value?.plan || typeof value.plan !== 'object' || Array.isArray(value.plan)) return response;
    for (const key of ['numerator','denominator']) {
      if (value.plan[key] === 1) value.plan[key] = null;
      else if (typeof value.plan[key] !== 'string') return {choices:[]};
    }
    return { ...response, choices:[{ ...choice, message:{ ...choice.message, content:JSON.stringify(value) } }] };
  } });
}
