# Does a workload-specific one-call route transfer to new questions?

The preceding 96-question experiment selected Qwen3-Coder-Next for standalone commonsense questions and Llama 3.3 for continuations. That selection used only the earlier calibration run, scored 80/96 and beat fixed Qwen by two. Here the route was frozen and the models answered 256 new questions. Qwen has 79.7B total parameters and Llama 70.6B. Both ran locally with the verified model digests. [Earlier one-call result](PEER.md)

## Results

The one-call workload selector scored **212/256**. Fixed Qwen scored **210**, and fixed Llama scored **218** with the fewest measured tokens. The earlier two-question advantage over Qwen replicated in absolute count. The earlier ranking against Llama reversed. On this cohort, Llama led on both workloads.

| One call per question | CommonsenseQA / 128 | HellaSwag / 128 | Correct / 256 | Tokens | Median call ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen 79.7B | 100 | 110 | 210 | 52,576 | 651 |
| Llama 70.6B | 106 | 112 | **218** | **47,638** | 4,486 |
| Declared workload | 100 | 112 | 212 | 49,537 | 1,278 |
| Neutral text classifier | 100 | 112 | 212 | 51,574 | 691 |
| Classifier with native source cue | 100 | 112 | 212 | 49,537 | 1,278 |

Against Qwen the declared route rescued six and lost four. Against Llama it rescued seven and lost thirteen. The two-sided paired exact p-values were 0.754 and 0.263 respectively. A key-aware selector could score 229; none of the observable routes reached it. The neutral classifier recognized 47 continuations and used its Qwen fallback on 81 inputs, accounting for 26,056 tokens. Native wording resolved all 256 requests without classifier fallback.

On the 128 paired items, declared routing scored **108 in both layouts**, but ten choices changed, four becoming correct and four becoming incorrect. Qwen scored 105 then 103; Llama scored 109 then 107. The neutral classifier fell from 107 to 104. Buying a second layout on every item and a witness for ten conflicts scored **107** at 266 calls and 51,229 tokens, versus 108 at 128 calls on the original layout.

Acquisition made 768 local calls and recorded 149,896 server tokens. Both invalid ballots were original Qwen answers that reached the 96-token cap. A supplementary missing-output fallback, added after the invalid count was known, recovered both with two Llama calls and 257 tokens. That took Qwen to 212 and the declared route to 214; fixed Llama still led with 218. This supplement uses already sealed independent ballots. The topic restriction, quantized models, multiple-choice format and small directional differences limit generalization. [Complete sealed scores, comparisons and costs](workload-results.json)

## Design

Select 128 CommonsenseQA and 128 HellaSwag validation questions. Check independent official keys against the pinned FusionBench full-test questions. Exclude previously archived questions from partial-test and train, both earlier live cohorts, duplicate official question IDs, duplicate options, position-referencing options, and filtered out-of-scope topics. Hash-order the remaining candidates within workload. The references have their own pinned file; acquisition reads the separate visible inputs only.

Both workers receive the same neutral instruction and option format, at temperature zero with a 96-token output cap. The HellaSwag release's explicit continuation question and context prefix are removed. Compare five one-call routes on the same counterfactual responses:

- Always use Qwen, or always use Llama.
- Use the caller-declared type with the frozen model assignment.
- Classify the neutral stem: an explicit continuation question or an unfinished final sentence following sentence punctuation goes to Llama. A final question mark goes to Qwen. Other requests fall back to Qwen.
- Apply the same classifier to the native source stem, then send the same neutral request to the selected worker. This measures the value of retaining the native routing cue.

Every second selected question also receives a nonzero cyclic shift of its choices. All models see the same displayed labels, and grading maps them back to the canonical options. There are 64 paired questions in each workload and 32 per workload with each call order. Shift sizes are distributed across the available nonzero offsets. On CommonsenseQA specific shifts coincide with call order, so shift-specific effects cannot be isolated. The reported stability comparison pools the counterbalanced orders.

The registered witness condition always charges two presentations of the declared lead on each paired question. If it changes its answer, charge one independent ballot from the other family on the original layout. Accept the new answer only if the independent ballot confirms it. Count every paid-for ballot in the simulated policy, including an unsuccessful confirmation. Reported call times come from the counterfactual acquisition sequence and depend on cache and model loading.

## Reproduce

Use the [previous cache layout](PEER.md). The two preceding input files are hash-pinned for exclusion. A new run needs the same two installed Ollama model digests and the loopback server. Acquisition binds each request to its exact wire body, retains measured usage, and refuses an unresolved prior attempt. Scoring runs offline, verifies the sealed receipt set, and opens the separate key file only afterwards.

```sh
uv run --no-project --with duckdb==2.0.1 python workload_prepare.py "$CACHE" "$RUN"
node workload_acquire.mjs "$RUN"
node workload_score.mjs "$RUN"
node --test workload_vote.test.mjs
```
