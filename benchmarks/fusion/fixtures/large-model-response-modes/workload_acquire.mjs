import { collect } from './workload_vote.mjs';

if (process.argv.length !== 3) throw new Error('usage: node workload_acquire.mjs RUN_DIRECTORY');
await collect(process.argv[2], true);
