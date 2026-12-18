# Deepmerge clone-hook comparison

Can two small-model edits beat choosing one of the same two drafts? This replay uses a real Fastify feature request. Adding a clone hook should let callers preserve a nested Buffer by reference while ordinary records still get copied. The experiment used the parent and test revisions from [fastify/deepmerge#13](https://github.com/fastify/deepmerge/pull/13).

Two blocks used the same parent file, prompt, 1,536-output-token limit and two visible checks. Block A called Mistral Small, Luna and Sol in that order. Block B reversed the order. Luna and Sol used low reasoning effort. Each pair compared the cheapest visibly passing small-model draft with Fusion's edit union on the same two responses. Both policies paid both generation costs. Sol ran once per block as a separate comparator.

| Output | USD, A / B | Custom cases (64), A / B | Compatibility (11), A / B | Parent suite (52), A / B | Updated suite (59), A / B |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mistral Small | 0.000640 / 0.000646 | 16 / 0 | 7 / 0 | 37 / 52 | 41 / 53 |
| Luna | 0.000433 / 0.000270 | 64 / 64 | 11 / 11 | 52 / 52 | 58 / 58 |
| Two-call router | 0.001073 / 0.000916 | 64 / 64 | 11 / 11 | 52 / 52 | 58 / 58 |
| Two-call edit union | 0.001073 / 0.000916 | 64 / 64 | 11 / 11 | 52 / 52 | 58 / 58 |
| Sol | 0.008739 / 0.004049 | 64 / 64 | 11 / 11 | 52 / 52 | 59 / 59 |

Luna and both unions missed the upstream test that merges two Buffers at the same key. The 64 custom cases varied object type, side, nesting and callback behavior, always with disjoint keys. Both Sol draws passed every check. On this task the union added verification work without improving held-out accuracy over the two-call router. Costs are gateway tariff estimates with reported cache hits. The six physical calls cost $0.014777 in total. The router and union rows reuse those draws.

The original workflow used six verifier calls in each block. It credited Mistral in block B even though the returned file matched Luna's exactly. Skipping byte-identical replacements took three verifier calls per block, preserved both output hashes and credited only Luna in B. Block A retained a real Mistral edit with no observed score improvement. The two paired repetitions cover one historical public task. The prompt and evaluation were frozen before generating the six drafts. Model training exposure is unknown.

## Offline replay

Use Node 24 and two exported trees from a local upstream Git checkout. The following commands run from this fixture's directory, with the exports written under a new temporary directory.

```sh
scratch=$(mktemp -d)
mkdir "$scratch/parent" "$scratch/revision"
git -C "$DEEPMERGE_REPO" archive f6aefc31fa87047911f3ae119a627061f8927cfe | tar -x -C "$scratch/parent"
git -C "$DEEPMERGE_REPO" archive 745b30c794c684ceecddfceabc7c5d3da3cb08af | tar -x -C "$scratch/revision"
node replay.mjs "$scratch/parent" "$scratch/revision"
```

To repeat both package suites as well, pass an existing `node_modules` directory containing TAP 16.3.10 and its dependencies as the third argument. The replay checks hashes for the package manifest, suite inputs and both original source files before running those suites. Candidate execution uses scratch copies. The recorded qualification used Node 24 on Linux arm64 in a read-only container with networking disabled.

`draws.json` contains the admitted edits, costs and token counts. `results.json` holds the prompt, source hashes, selection decisions and case scores. Under each source digest, package files are sorted by filename. Each entry records passing top-level TAP tests, total top-level tests, plan completeness and process success. The replay recognizes the exact pre-fix implementation to reproduce its six checks, and compares later versions against the three-check result. The upstream source and tests are MIT licensed. [Fastify license](./LICENSE)

## Repairing the missed Buffer collision

A follow-up gave both workers one additional example. If both inputs contain a Buffer at the same key, an identity callback should return the source Buffer. Each worker received the same instruction on two starting files, the original source and the first Luna draft from the initial trial. A separate 64-case matrix varied Buffer contents, nesting, key type, callback return and the merge-all option. The original source and the saved draft failed all 64 cases. The upstream fix passed all 64.

| Worker and starting file | Full path USD | Visible checks (3) | Same-key cases (64) | Updated suite |
| --- | ---: | ---: | ---: | --- |
| Mistral on Luna's draft | 0.000942 | 1 | 0 | 56/59 |
| Luna on original source | 0.000610 | 3 | 64 | 59/59 |
| Luna on Luna's draft | 0.000960 | Compile failure | Compile failure | Suite could not complete |
| Mistral on original source | 0.000667 | 0 | 0 | 53/59 |

Luna on the original also passed all 52 original top-level package tests and the previous 75 held-out checks. The sequential prices include the first Luna draft's $0.000433 acquisition cost. Four additional physical calls cost $0.002313. The same-model repair produced invalid JavaScript. Its first verifier invocation mislabeled the compiler failure as a runtime failure. Replaying the recorded response offline recovered the failure classification without another generation.

The new example came from the initial run's upstream failure. The follow-up froze the prompt, source views and new probes before dispatch. Each cell has one draw. The earlier Sol runs used the original prompt.

Append `--collisions` to either replay command to reconstruct the four additional responses, verify the seed-inclusive costs and check all 64 same-key cases. With TAP dependencies supplied, the replay also checks every repaired source against both upstream suites.

After all ten model outputs were sealed, an additional differential check compared the returned value and its object identity with the upstream fix. It crossed ten value types in each argument position, three hook settings and two nesting depths. Callback traces were scored separately.

| Source | Returned values matching upstream (600) | Both value and callback trace (600) |
| --- | ---: | ---: |
| Upstream parent | 482 | 482 |
| Upstream fix | 600 | 600 |
| Original two-call router and edit union, both blocks | 562 | 562 |
| Original Sol, blocks A / B | 494 / 486 | 494 / 482 |
| Luna on original after disclosing the Buffer example | 514 | 514 |

One specific difference occurs with a plain record on the left and a Buffer on the right. With the identity hook, the follow-up Luna output differs from upstream. Its 59/59 upstream package score and 64/64 same-key Buffer score therefore describe a narrower behavior. The 600 combinations characterize compatibility with this pinned revision. They have no production frequency weighting. The `--collisions` replay checks these outcomes for all thirteen source artifacts, including the compile failure.

## Large-model review

Run the same replay command with `--frontier` as its final argument to check the large-model drafts and review policies. Supply the TAP dependency directory before the flag to run both upstream suites. The replay reconstructs each source from the exact parent or writer draft, then measures each review against that same writer's starting point. [Experiment and results](./frontier/README.md)
