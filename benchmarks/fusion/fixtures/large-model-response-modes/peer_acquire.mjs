import { study } from './peer_vote.mjs';

if (process.argv.length !== 3) throw new Error('usage: node peer_acquire.mjs RUN_DIRECTORY');
await study(process.argv[2], true);
