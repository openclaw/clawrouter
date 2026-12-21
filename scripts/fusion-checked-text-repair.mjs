import {isPromise} from 'node:util/types';

// A malformed feedback record may contain the result of an async map. Discard its
// rejections without reading getters or reporting the verifier's private values.
function discardInvalidFeedback(feedback) {
  const pending = [feedback], seen = new WeakSet();
  while (pending.length) {
    const value = pending.pop();
    if (value === null || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    if (isPromise(value)) {
      Promise.prototype.then.call(value, undefined, () => {});
    } else {
      for (const key of Reflect.ownKeys(value)) {
        pending.push(Object.getOwnPropertyDescriptor(value, key)?.value);
      }
    }
  }
  throw new Error('invalid_checked_text_feedback');
}

export function repairMessages(messages, original, feedback, instruction = 'Return only the requested answer.') {
  const names = ['input', 'expected', 'actual'];
  const values = new Map();
  if (feedback && typeof feedback === 'object') {
    for (const name of Reflect.ownKeys(feedback)) {
      const value = Object.getOwnPropertyDescriptor(feedback, name)?.value;
      values.set(name, value);
    }
  }
  if (values.size !== names.length || !names.every(name => {
    const value = values.get(name);
    return typeof value === 'string' && value.length <= 1600 && [...value].length <= 800;
  })) discardInvalidFeedback(feedback);

  const supplement = [
    'The previous attempt failed one public case. Produce a complete replacement.',
    'Previous attempt:', original || '(no delivered answer)',
    'Public input:', values.get('input'),
    'Expected result:', values.get('expected'),
    'Observed result:', values.get('actual'),
    instruction,
  ];
  const last = messages.at(-1);
  if (last.role !== 'user') return [...messages, {role: 'user', content: supplement.join('\n')}];
  return [...messages.slice(0, -1), {role: 'user', content: last.content + '\n\n' + supplement.join('\n')}];
}
