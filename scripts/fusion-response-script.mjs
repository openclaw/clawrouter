// The caller supplies an expected writing system. A script check cannot identify a language.
const scripts = new Map([
  ['Arab', /\p{Script=Arabic}/u], ['Armn', /\p{Script=Armenian}/u],
  ['Cyrl', /\p{Script=Cyrillic}/u], ['Deva', /\p{Script=Devanagari}/u],
  ['Hans', /\p{Script=Han}/u], ['Hant', /\p{Script=Han}/u],
  ['Hang', /\p{Script=Hangul}/u], ['Jpan', /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u],
  ['Thai', /\p{Script=Thai}/u],
]);
const letter = /\p{Letter}/u;
const latin = /\p{Script=Latin}/u;

export function responseScriptCounts(script, text) {
  const expected = scripts.get(script);
  if (!expected) return null;
  let letters = 0;
  let targetLetters = 0;
  let latinWords = 0;
  let run = 0;
  for (const character of text.normalize('NFC').replace(/\{\{[A-Za-z_]\w*\}\}/g, ' ')) {
    const isLetter = letter.test(character);
    if (isLetter) letters++;
    if (isLetter && expected.test(character)) targetLetters++;
    run = isLetter && latin.test(character) ? run + 1 : 0;
    if (run === 2) latinWords++;
  }
  return { targetLetters, latinWords, letters };
}

/** For explicitly requested prose. A caller can also require a known output contract on replacements. */
export async function selectResponseScript(script, first, fetchPeer, { acceptPeer = () => true } = {}) {
  if (typeof first !== 'string' || typeof fetchPeer !== 'function') throw new TypeError('expected a first response and peer callback');
  if (typeof acceptPeer !== 'function') throw new TypeError('expected a peer acceptance check');
  const observed = responseScriptCounts(script, first);
  if (!observed) return { text: first, outcome: 'unsupported', peerRequested: false };
  if (observed.targetLetters || observed.latinWords < 5) return { text: first, outcome: 'first', peerRequested: false };
  const peer = await fetchPeer();
  const alternative = typeof peer === 'string' && responseScriptCounts(script, peer);
  if (alternative && alternative.targetLetters >= 2 && 2 * alternative.targetLetters > alternative.letters
    && await acceptPeer(peer) === true) {
    return { text: peer, outcome: 'peer', peerRequested: true };
  }
  return { text: first, outcome: 'unresolved', peerRequested: true };
}
