# Do independent references help match published preferences?

A checklist and model-generated reference improved GPT-4's selections on a set of instruction-following and arithmetic cases. Here the same idea goes up against direct GPT-4 judging on three different preference datasets. We froze the comparison before reading their inputs or predictions. [Earlier evidence-judge benchmark](https://github.com/openclaw/clawrouter/pull/2179) · [Transfer protocol](protocol.md)

| Dataset | Scorable pairs | Direct GPT-4 | GPT-4 with evidence | Conditional GPT-4 / PaLM 2 panel |
| --- | ---: | ---: | ---: | ---: |
| FairEval | 66 | 46 | 41 | 41 |
| LLMEval² | 199 | 150 | 147 | 150 |
| MT-Bench | 195 | 156 | 155 | 156 |
| **Total** | **460** | **352** | **343** | **347** |

Direct GPT-4 agreed with **76.52%** of the published preferences. The evidence judge agreed with **74.57%**, correcting 17 direct judgments and reversing 26 that previously matched the labels. The difference was **−1.96 percentage points**. Resampling the 338 instruction clusters gave a descriptive 95% interval of −4.68 to +0.70 points. Giving each instruction equal weight yielded 75.87% direct and 73.23% with evidence.

Reversing the two candidates for every judgment gave **359, 359 and 362** on the same 460 pairs. PaLM 2 alone scored 303 direct and 294 with evidence on the initial order, then 314 and 302 on the other order. The response format, parsing and final decoding settings match within each model. The judge prompt differs. This comparison estimates the combined effect of the judging instructions, checklist and generated reference.

The conditional panel uses direct GPT-4 and PaLM 2 first. On initial-order disagreements or abstentions it requests a GPT-4 checklist, reference and judgment. That happened on 115 pairs, for 1,265 logical model calls. Direct GPT-4 used 460 and unconditional GPT-4 evidence used 1,380. Token consumption, billing and latency are unavailable. The result supports keeping the evidence judge optional for preference ranking.

## Data and scoring

The released processed datasets contain 466 rows and exclude tied preferences. The upstream authors sampled LLMEval² and MT-Bench and used majority preferences for MT-Bench. Five MT-Bench rows repeated canonical pairs. One LLMEval² row assigned a positional preference to two identical candidate texts. Counting that row as a miss for every method leaves the aggregate numerators unchanged and gives a denominator of 461. No instruction text overlapped the two earlier cohorts. These archived preferences concern the selection of completed answers. [Dataset preparation](https://github.com/princeton-nlp/LLMBar/blob/900616bff90b6c6c8e1681f7d079250637c55992/README.md)

The SHA-256 digest of the instruction and sorted candidate strings selects the initial order without seeing the label. The scorer runs the shipped two-stage vote CLI on both orientations. The opposite presentation is a sensitivity analysis on the same questions. The label-only table includes instruction hashes for clustering.

```sh
fixture=benchmarks/fusion/fixtures/llmbar-preference-transfer
python3 "$fixture/score.py"
```

To rebuild, use the source files under the paths in [sources.json](sources.json) from the pinned revision. The builder checks the consumed source digests, reparses all stored judgments, verifies the semantic choice in both orders and checks the joins to the source preferences.

```sh
python3 "$fixture/build_table.py" "$SOURCE_ROOT" > rebuilt.csv
cmp "$fixture/votes.csv" rebuilt.csv
```
