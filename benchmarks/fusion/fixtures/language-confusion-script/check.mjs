import { createInterface } from 'node:readline';
import { responseScriptCounts, selectResponseScript } from '../../../../scripts/fusion-response-script.mjs';

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const { script, first, peer, eligibleByContract = true } = JSON.parse(line);
  let calls = 0;
  const result = await selectResponseScript(script, first, () => { calls++; return peer; }, { acceptPeer: () => eligibleByContract });
  if (calls !== Number(result.peerRequested) || result.text !== (result.outcome === 'peer' ? peer : first)) {
    throw new Error('inconsistent selection');
  }
  const facts = responseScriptCounts(script, peer);
  const loosePeer = Boolean(facts && facts.targetLetters >= 2);
  const strictPeer = loosePeer && facts.targetLetters * 2 > facts.letters;
  const loose = result.peerRequested ? (loosePeer ? 'peer' : 'unresolved') : result.outcome;
  process.stdout.write(JSON.stringify({ strict: result.outcome, loose, strictPeer, loosePeer }) + '\n');
}
