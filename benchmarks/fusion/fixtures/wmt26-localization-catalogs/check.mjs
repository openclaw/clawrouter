import { selectLocalizationCatalog } from '../../../../scripts/fusion-localization-catalog.mjs';

process.stdin.setEncoding('utf8');
let text = '';
for await (const chunk of process.stdin) text += chunk;
const rows = JSON.parse(text);
const out = [];
for (const { source, first, peer } of rows) {
  const onlyFirst = await selectLocalizationCatalog(source, first, () => null);
  const onlyPeer = await selectLocalizationCatalog(source, peer, () => null);
  let requests = [];
  const result = await selectLocalizationCatalog(source, first, keys => {
    requests.push(keys);
    return peer;
  });
  if (requests.length !== Number(result.peerRequested)) throw Error('wrong callback count');
  out.push({ first: [onlyFirst.status, onlyFirst.firstUsable], peer: [onlyPeer.status, onlyPeer.firstUsable],
    result, requestedKeys: requests[0] ?? [] });
}
process.stdout.write(JSON.stringify(out));
