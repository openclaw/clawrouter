import { preservesNamedPlaceholders, selectPlaceholderTranslation }
  from '../../../../scripts/fusion-placeholder-fallback.mjs';

process.stdin.setEncoding('utf8');
let input = '';
for await (const chunk of process.stdin) input += chunk;
const decisions = [];
for (const { source, first, peer } of JSON.parse(input)) {
  let calls = 0;
  const chosen = await selectPlaceholderTranslation(source, first, () => { calls++; return peer; });
  if (calls !== Number(chosen.peerRequested) || chosen.text !== (chosen.selected === 'first' ? first : peer)) {
    throw new Error('inconsistent selector result');
  }
  decisions.push({
    first_ok: preservesNamedPlaceholders(source, first),
    peer_ok: preservesNamedPlaceholders(source, peer),
    requested: chosen.peerRequested,
    switched: chosen.selected === 'peer',
  });
}
process.stdout.write(JSON.stringify(decisions));
