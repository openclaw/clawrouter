import { hash } from './fusion-workloads.mjs';

export const fileDigests = files => Object.fromEntries(files.map(file => [file.path, hash(file.content)]));
