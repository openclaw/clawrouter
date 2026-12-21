# Skip a reader when its proposal cannot change the decision

In the Qwen 397B, GPT-5.2 and Opus 4.5 panel, checking the right peer first used **78,937,045** recorded agent tokens instead of **89,109,374** across 500 held decisions, a reduction of **11.42%**. The replay checked the winning source and the SHA-256 digest of its archived message history in every decision. The same method saved 5.36% of agent tokens on the earlier three-model panel.

| Release and domain | First peer consulted | Earlier → new trajectories | Earlier → new agent turns | Earlier → new agent tokens |
| --- | --- | ---: | ---: | ---: |
| Paper retail | GPT-4.1 | 826 → 800 | 10,842 → 10,216 | 68,350,335 → 64,616,959 |
| Paper airline | GPT-4.1 | 449 → 410 | 5,048 → 4,701 | 32,932,031 → 31,240,021 |
| 397B retail | GPT-5.2 | 795 → 789 | 7,939 → 7,637 | 59,388,208 → 53,606,156 |
| 397B airline | Opus 4.5 | 412 → 372 | 3,643 → 3,140 | 29,721,166 → 25,330,889 |

The earlier rule already skipped its last reader when its first two complete proposals agreed. The new caller also stops when the consulted peer abstains, and accepts either peer as the first one to check. For example, in the newer retail panel it consulted Qwen on 125 decisions instead of 332. It consulted GPT on 332 instead of 131. That distinction explains why six fewer trajectories can save almost six million tokens.

The primary and its two peers retain their original source preference. On each release and domain, the order with the lower total input + output agent tokens on calibration was used on held tasks. Costs, grades and token counts never reach the selection callback. Token counts reflect the provider's tokenizer, and total dollar costs for the 397B panel are unknown because Qwen lacks a price. The paper panels' combined recorded agent and simulated-user estimate fell by $3.57. All results are retrospective. Neither live latency nor monetary savings on a live provider were measured.

## Calling the reader

The [provider-neutral reader](../../../../scripts/fusion-corroborated-reader.mjs) accepts three async callbacks. Each returns its original response. `keyOf` projects a complete proposal to a nonempty, exact-comparison string, or returns `null` for an incomplete proposal. Choose a key that captures the entire decision that must agree. Keep original values, provenance and usage on the response. The caller returns the selected source index, its unchanged response object, and the observations actually obtained in dispatch order.

```js
import { readCorroborated } from './scripts/fusion-corroborated-reader.mjs';

const { value, source, observations } = await readCorroborated({
  readers: [readPrimary, readPreferredPeer, readOtherPeer],
  keyOf: response => response.completeProposalKey,
  firstPeer: 2,
});
```

The initial reader wins if a consulted peer abstains or agrees with it. Otherwise the remaining reader is needed. When both peers support the same alternative, the preferred peer (index 1) always supplies the result, including when consulted last. The callback contract supports pure proposals and independent reads; executing side effects in multiple callbacks would require a separate transaction model.

## Reproduce the call counts

Use the two [pinned paper](paper-files.json) and [frontier](frontier-files.json) file sets. No paid inference is required. The Python projection verifies and joins inputs and derives the reader preference on calibration. Node calls the same reader that applications import, checks the winning source, returned object and selected transcript digest in both consultation orders, and reports usage by source.

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/order_inputs.py CACHE |
  node benchmarks/fusion/fixtures/tau2-service-trials/order.mjs
node --test test/fusion-corroborated-reader.test.mjs
```

The [same-checkpoint replay](repeats.md) measures savings relative to agreement-only stopping when the incumbent and both peers use separate trials of the same model.
