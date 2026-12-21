/**
 * Readers are ordered by source preference. A complete matching proposal from
 * both peers can replace the incumbent. keyOf returns an opaque string or null
 * for an incomplete proposal. The original response and source index survive
 * even when peer 2 is consulted before peer 1.
 */
export async function readCorroborated({ readers, keyOf, firstPeer = 1 }) {
  if (!Array.isArray(readers) || readers.length !== 3 || Array.from(readers).some(r => typeof r !== 'function')) {
    throw new TypeError('Provide three reader callbacks in source preference order.');
  }
  if (typeof keyOf !== 'function' || (firstPeer !== 1 && firstPeer !== 2)) {
    throw new TypeError('Provide a proposal key function and a first peer of 1 or 2.');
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
  let chosen = incumbent;
  if (probe.key !== null && probe.key !== incumbent.key) {
    const other = await observe(3 - firstPeer);
    if (other.key === probe.key) chosen = firstPeer === 1 ? probe : other;
  }
  return { source: chosen.source, value: chosen.value, observations };
}
