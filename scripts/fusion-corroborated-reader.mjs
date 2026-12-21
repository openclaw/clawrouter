/**
 * Readers are ordered by source preference. A complete matching proposal from
 * both peers can replace the incumbent. keyOf returns an opaque string or null
 * for an incomplete proposal. The original response and source index survive
 * even when peer 2 is consulted before peer 1. If supplied, scoreUnmatched
 * ranks original values only when no complete pair agrees. keepOnProbeAbstention
 * restricts scoring to the original agreement-only request schedule.
 */
export async function readCorroborated({ readers, keyOf, firstPeer = 1, scoreUnmatched, keepOnProbeAbstention = false }) {
  if (!Array.isArray(readers) || readers.length !== 3 || Array.from(readers).some(r => typeof r !== 'function')) {
    throw new TypeError('Provide three reader callbacks in source preference order.');
  }
  if (typeof keyOf !== 'function' || (firstPeer !== 1 && firstPeer !== 2)) {
    throw new TypeError('Provide a proposal key function and a first peer of 1 or 2.');
  }

  if (scoreUnmatched !== undefined && typeof scoreUnmatched !== 'function') {
    throw new TypeError('Provide a function to score unmatched proposals.');
  }

  if (typeof keepOnProbeAbstention !== 'boolean') {
    throw new TypeError('keepOnProbeAbstention must be a boolean.');
  }

  const observations = [];
  async function observe(source) {
    const value = await readers[source]();
    const key = keyOf(value);
    if (key !== null && (typeof key !== 'string' || key.length === 0)) {
      throw new TypeError('A complete proposal needs a nonempty key. Return null to abstain.');
    }
    const observation = { source, value, key };
    observations.push(observation);
    return observation;
  }

  const incumbent = await observe(0);
  const probe = await observe(firstPeer);
  const result = ({ source, value }) => ({ source, value, observations });
  if (probe.key !== null && probe.key === incumbent.key) return result(incumbent);
  if (probe.key === null && (!scoreUnmatched || keepOnProbeAbstention)) return result(incumbent);

  const other = await observe(3 - firstPeer);
  const peers = firstPeer === 1 ? [probe, other] : [other, probe];
  if (probe.key !== null && probe.key === other.key) return result(peers[0]);
  if (!scoreUnmatched || (incumbent.key !== null && incumbent.key === other.key)) return result(incumbent);

  let chosen = incumbent;
  let highest = -Infinity;
  for (const candidate of [incumbent, ...peers]) {
    const score = await scoreUnmatched(candidate.value);
    if (!Number.isFinite(score)) throw new TypeError('An unmatched proposal needs a finite numeric score.');
    if (score > highest) {
      chosen = candidate;
      highest = score;
    }
  }
  return result(chosen);
}
