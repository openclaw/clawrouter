import { runStudy } from './live_vote.mjs';

if (process.argv.length !== 3) throw new Error('usage: node live_acquire.mjs RUN_DIRECTORY');
await runStudy(process.argv[2], true);
