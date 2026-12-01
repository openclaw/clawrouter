# Fallback evaluation against independent controls

A public-test-gated fallback matches the strong-only control on this cached
30-task development panel at 54.9% lower normalized model cost. The learned
same-language policy makes exactly the same decisions as the public-test gate.
The result supports testing the simpler fallback first; it does not show an
additional benefit from learned routing or qualify production behavior.

| Policy | Stop after draft | Successes | Lost strong successes | Normalized cost, microUSD |
| --- | ---: | ---: | ---: | ---: |
| Tiny only | 30 | 23/30 | 6 | 48,476 |
| Strong only | — | 29/30 | — | 323,573 |
| Go-trained post-draft policy | 0 | 29/30 | 0 | 372,049 |
| Same-language, source-file holdouts | 23 | 29/30 | 0 | 145,958 |
| Public-test-gated fallback | 23 | 29/30 | 0 | 145,958 |

The Go-trained policy uses three neighbors and a 0.5 cosine threshold. It never
stops on this JavaScript panel, so it pays for every draft and strong fallback.
The same-language policy uses the same fixed candidate grid, calibrated inside
each training fold. Every task sharing the target's source file is withheld
from training and from inner neighbor support. Its selected policy and decisions
are identical to a public-test gate on this panel.

A separate chronological batch check fits only on the first two batches and
removes every training task that shares a source file with the third batch.
It matches strong-only at 10/10, versus tiny-only at 9/10, for 34,619 normalized
microUSD versus 101,629 for strong-only. This is another partition of the same
previously exposed panel, not a second independent benchmark.

## Cost and quality contract

`scoreFallbackDecisions(rows, decisions)` evaluates an already frozen decision
panel. It does not train a policy or make provider calls. Each row contains the
draft outcome, independent strong outcome and their separate total model costs.
Each decision contains its own total routing cost, including retries.

A fallback pays for the draft, routing and independent strong attempt. A stop
pays for the draft and routing. Invalid decisions and failed public checks
always fall back. Costs include unsuccessful attempts. The strong-only baseline
pays only for its own attempt; it does not inherit the draft cost.

The development gate requires all of the following:

- No successful strong outcome is lost.
- Quality is at least strong-only and better than tiny-only.
- Total normalized cost is at least 20% below strong-only.

The scorer always returns `productionQualified: false`. It validates exact
trial membership, booleans, nonnegative safe integer costs and aggregate sums.
Use the same fixed tariff for every arm; normalized costs are not new spending.

## Evidence limits

All 30 tasks and outcomes were previously exposed during development. There are
20 source-file groups. Grouped validation prevents same-file training leakage
within this calculation; it does not remove prior experiment selection bias.
These JavaScript controls also use a different workflow from the Go training
panel. A future qualification needs new tasks, frozen policy decisions and
paired controls before production changes.

The cached replay made no new provider calls. Local embedding runtime is not
priced in the model-cost totals, and no latency win is claimed. The simple
public-test gate does not require embeddings. A passing public test is not a
proof of correctness: other development panels contain hidden failures after
public passes, so this result does not justify a universal stop rule.

The fixture retains anonymous trial/group labels, batch numbers, outcomes,
costs and frozen decisions. It omits source, prompts, completions and provider
identifiers. Replay with:

```sh
node --test test/fusion-fallback-evaluation.test.mjs
```
