# Can public contract checks select a repair on real D3 changes?

Three independent historical changes to one library cover [numeric coercion](https://github.com/d3/d3-array/commit/a873dcbd7cc99ba496f328bfbc0798e0f59f036a), [empty Cartesian products](https://github.com/d3/d3-array/commit/b70c9e0b1f562fd81ffc773517fe13a6923c2f17) and [fractional tick counts](https://github.com/d3/d3-array/commit/49510322eca878987c88392aaab2ba92ee0f545f). Sources, tests and license files are pinned in sources.json. Only the buggy module and issue brief are shown to writers. Selection sees contract checks written before inference. Final grading executes the upstream test group bodies inside the existing restricted Deno runner with a strict equality adapter. One failed assertion fails its group. A solved repair passes every upstream group and all five public checks. Source revisions are historical and may have been seen during training.

Run two independent draws from the pinned local Llama 3.3 70B and Qwen3-Coder-Next 80B-total models. Each gets the original module and the same 2,048-token budget. First draws use temperature 0 and seed 37. Second draws use temperature 0.35 and seed 113. Freeze the check sets and controls before acquiring any draft. Measure direct writers, both mixed retry directions and both same-family retries with the shipped strict passing-set selector. Compare an initial two-check gate with all five prewritten checks. Every gate uses only the named public checks, including for early exit and ties. Report oracle candidate coverage separately from selected outcomes, logical calls and token totals. Hold all upstream tests back from routing. The expanded gate adds three probes and may change both dispatch and selection. Count output-capped responses as unavailable. A mixed-route advantage on this panel requires strictly more full repairs than both matched same-family routes on the same gate. Three tasks from one repository cannot establish a general production advantage.

[TestGRAD](https://arxiv.org/abs/2610.10242) motivates checking whether competing patches behave differently. Its generated, adaptive tests differ from the five fixed contract probes here. The [patch-correctness audit](https://arxiv.org/abs/2611.10837) motivates keeping selection and final evidence distinct. The additional checks include named tick exports and accessor semantics that a single reproducer can miss. This protocol uses local inference and no paid API calls.


## Reproduction

From this directory, use Python 3.11+, Deno and Node. The pinned 12 small D3 source files are stored outside the repository. The optional fetch fills only missing files and verifies their digests. Replaying or grading an existing archive issues no inference requests.

```sh
python3 -B qualify.py "$cache" --fetch | diff - qualification.json
python3 -B report.py "$cache" | diff - scores.json
python3 -B -m unittest -q test_replay
```

When the original native journal and its seal are available in the cache, also compare `python3 -B drafts.py replay "$cache"` with drafts.json. The source patches, request identities and usage in drafts.json suffice for public regrading.

The controls ran with Deno 2.9.8, Node 26.13.0 and Python 3.14.10. The unchanged count, cross and ticks modules passed 3/4, 5/8 and 10/11 upstream groups respectively. The three empty-product groups have bounded execution because the unchanged implementation can loop. The corrected revisions passed all 23 groups and all 15 public probes.

## Observed repairs

Both gates selected complete first drafts on count and cross. Every first and second ticks draft gave the same five public verdicts as the original. The additional checks detected gaps in decimal reversal and the named exports, but supplied no new ranking between these four submissions. None passed the upstream small-count group. Even a perfect choice among these candidates would solve 2/3.

| Policy on three repairs | Full repairs | Upstream groups / 23 | Calls | Input / output tokens |
| --- | ---: | ---: | ---: | ---: |
| Raw Llama | 2 | 21 | 3 | 1,133 / 1,251 |
| Raw Qwen | 2 | 22 | 3 | 1,142 / 1,593 |
| Guarded Llama | 2 | 22 | 3 | 1,133 / 1,251 |
| Guarded Qwen | 2 | 22 | 3 | 1,142 / 1,593 |
| Llama → Llama | 2 | 22 | 4 | 1,818 / 1,891 |
| Llama → Qwen | 2 | 22 | 4 | 1,831 / 2,362 |
| Qwen → Qwen | 2 | 22 | 4 | 1,840 / 2,704 |
| Qwen → Llama | 2 | 22 | 4 | 1,827 / 2,233 |

The two- and five-check gates had identical dispatch, selections and scores on every task. The Llama guard retained the original ticks implementation, preserving one additional upstream group compared with its first draft. All 12 acquisition calls completed with 4,550 input and 5,463 output tokens and zero paid API spend. The count and cross repairs show both direct writers can fix these real defects. The ticks miss is a limit of the observed draft pool, which a stronger selector alone cannot repair. [Native source deltas and usage](drafts.json) · [Per-group grades and every decision](scores.json)

[Matched revisions with concrete public counterexamples](tick-feedback.md) test the remaining ticks failure from the original and both first drafts, with 84 additional full-export transfer inputs.
