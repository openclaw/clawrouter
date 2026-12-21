# Select a stronger result from exactly the same model calls

On Claude Sonnet 4.5 retail tasks, scoring three-way disagreement with local tool-outcome evidence selected **379/456 correct runs (83.11%)**. Agreement alone selected **360/456 (78.95%)**. Both policies consulted the identical 1,065 sandbox dialogues in the same order. That is **22 rescues, three losses and a 4.17-point net gain**. The paired 95% task-bootstrap interval was **+1.97 to +6.58 points**.

| Selection policy | Correct selections | Dialogues | Agent turns | Agent input + output tokens | Recorded agent + customer simulator cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| First Sonnet sample | 330/456 | 456 | 4,727 | 36,005,099 | $122.90 |
| Agreement | 360/456 | 1,065 | 11,103 | 84,657,489 | $289.01 |
| Evidence using the same calls | 379/456 | 1,065 | 11,103 | 84,657,489 | $289.01 |
| Evidence with extra calls after an abstention | 391/456 | 1,154 | 11,976 | 91,171,672 | $311.35 |

At least one of the three draws succeeded in 420/456 decisions. The totals replay four cyclic assignments per task using the same archived draws. Dollars sum the release's per-trajectory charges for every consultation in that workload. No new model calls were purchased. Local linear scoring requires eight observable features. Any external service a caller independently invokes to supply a score has its own cost.

## Selection rule

Set `keepOnProbeAbstention: true` together with `scoreUnmatched` on the [corroborated reader](../../../../scripts/fusion-corroborated-reader.mjs). Match the incumbent with the first peer under the usual rule. If that peer abstains, return the incumbent. When the ordinary agreement rule requires a third reader, keep any complete majority. Only when none exists, compare the already observed results with the supplied evidence scorer. Tied scores keep source preference. The first peer can be either peer; the Sonnet benchmark fixed it to source 1. The caller selects an original result and never executes proposed tools.

## Previously unused checkpoint

The Sonnet checkpoint, scoring rule, feature set, folds, included decisions and cost comparison were fixed before inspecting its outcomes. All four trials of all 114 tasks have native grades. Sierra used `anthropic/claude-sonnet-4-5-20250929` with temperature 0 and a GPT-5.2 low customer. The task definitions, non-agent configuration, per-trial seeds and evaluator revision `7324fb57cb6819e77937c79964db916f5b068e31` match the existing GPT-5.2 reference. The four trials involve an interacting simulated customer. They are distinct trajectories even with agent temperature set to zero. The [official archive](https://sierra-tau-bench-public.s3.us-west-2.amazonaws.com/submissions/claude-sonnet-4-5_sierra_2026-02-26/trajectories/claude-sonnet-4-5_enabled_retail_gpt-5.2_4trials.json) contains 34,284,046 bytes with SHA-256 `f344a3a63783018b693f2a1a60b80b9d4f86fce6d5df74c0fcba647baacbea00`.

The [old-release fit](process.md) sees neither target grades nor the old trials of the target task fold. The JS caller receives proposal identities, transcript digests and scores. The replay checks each actual callback sequence and original selected source separately from the native grader. The paired bootstrap resamples 114 task groups, conditional on the trained fits and recorded simulations. This is checkpoint transfer on familiar retail tasks. There is no live customer experiment.

## Other rosters

On the [Gemini 3 Pro complete-task cohort](gemini.md), the fixed-call policy selected 321/376 correct versus 316/376, at 859 consultations and 46,042,171 tokens for both. The paired difference was +1.33 points [−0.53, +3.19]. The 20 infrastructure errors still preclude a full-cohort estimate.

| Domain | Roster | Agreement % | Evidence at same calls % | Difference, pp [paired 95%] |
| --- | --- | ---: | ---: | ---: |
| retail | Qwen / GPT / Opus | 89.69 | 89.69 | +0.00 [-1.97, +1.97] |
| retail | Qwen 397B ×3 | 89.47 | 90.79 | +1.32 [-0.44, +3.07] |
| retail | GPT-5.2 high ×3 | 87.06 | 89.47 | +2.41 [-0.22, +5.04] |
| retail | Opus 4.5 high ×3 | 85.75 | 87.94 | +2.19 [+0.44, +4.17] |
| airline | Qwen / GPT / Opus | 86.50 | 86.50 | +0.00 [-5.00, +4.50] |
| airline | Qwen 397B ×3 | 83.50 | 82.50 | -1.00 [-4.00, +2.00] |
| airline | GPT-5.2 high ×3 | 85.50 | 86.00 | +0.50 [-1.50, +3.00] |
| airline | Opus 4.5 high ×3 | 87.50 | 87.50 | +0.00 [-2.00, +2.00] |

The comparison works best for repeated retail checkpoints. It changed decisions in both directions on mixed rosters, with zero net gain in each domain. Airline results varied by checkpoint. A separate 17-model DecisionReplay study found strongly correlated wrong answers and reported that indiscriminate pooling lost to a well-chosen single model. Its released per-option probabilities differ from the action proposals evaluated here. [DecisionReplay](https://arxiv.org/abs/2611.34627)

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/gemini_transfer.py /path/to/archives --checkpoint sonnet
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/gemini_transfer.py /path/to/archives --checkpoint gemini
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/process_transfer.py /path/to/archives
```
