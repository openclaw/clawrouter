import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const { checks, feedback } = JSON.parse(await readFile(new URL('./public.json', import.meta.url), 'utf8'));

export function verify(text) {
  const digest = createHash('sha256').update(text).digest('hex');
  if (!Object.hasOwn(checks, digest)) throw new Error('unknown numerical candidate');
  return { 'case-1': checks[digest] };
}

export function repairFeedback() {
  if (!feedback) throw new Error('no failing public example');
  return feedback;
}
