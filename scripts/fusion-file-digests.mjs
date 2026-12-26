import { createHash } from 'node:crypto';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const fileDigests = files => Object.fromEntries(files.map(file => [file.path, hash(file.content)]));
