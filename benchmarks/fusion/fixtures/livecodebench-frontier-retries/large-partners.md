# Choosing a larger fallback checkpoint

Use ten actual draws from each of four named LiveCodeBench submissions on the 40 calibration and 40 disjoint LeetCode tasks in the [multiple-example study](more-examples.md). The pool contains GPT-4o-2024-08-06, Claude 3.5 Sonnet-20241022, [DeepSeek-V3](https://huggingface.co/deepseek-ai/DeepSeek-V3) and [DeepSeek-R1-0528](https://huggingface.co/deepseek-ai/DeepSeek-R1-0528). V3 has 671B total parameters and activates 37B per token. The submitted R1 configuration uses temperature 0.6; the other three use 0.2. These are archived experiments on older questions and may include training contamination. There is no live provider receipt or billing data.

## Prospective comparison

Start from GPT. Keep it if all its public examples pass; otherwise make one retry. A replacement must gain a passing example without losing a pass. Compare the following policies:

- Repeat GPT; this is the primary equal-call control.
- Use a single fallback chosen on calibration from GPT, Claude, V3, R1 in that tie order.
- Choose a fallback separately for anchors passing zero examples and anchors passing at least one but fewer than all. With fewer than five distinct calibration problems contributing anchors to a category, use the global fallback.

Fit choices on calibration official full-suite outcomes only. Average over ten anchor indices and every eligible alternate (nine other indices for a same-checkpoint retry, ten across checkpoints). Each problem has equal weight. Score each candidate's net full-suite solves, including regressive replacements. Freeze the fitted choices before grading the additional models on the disjoint problems. Compare both choices against all direct models, each model's own checked retry, every fixed GPT fallback and the recorded pair ceilings. Winner selection after reading transfer labels is retrospective. Contrast different submission configurations rather than assigning differences to provider or parameter count.

Before scoring either DeepSeek checkpoint, also register R1 as a secondary first model. Fit its fallback separately on the original panel using the same two policies. Its tie order is R1, GPT, Claude, V3. This measures whether a second checkpoint improves on repeating the large reasoning model on exactly the same failures. Report this direction regardless of its outcome.

## Transfer outcomes

The calibration fit (`d853d0b` on the original branch) chose R1 for the GPT anchor globally and for both failure categories. Five calibration problems supplied anchors failing all their examples, and eight supplied partial passes. R1 itself failed no calibration examples, so its registered tie rule selected a same-R1 retry. No condition-specific partner change was learned.

| Checkpoint | Direct full-suite pass | Own checked retry | Own retry calls per problem | As GPT's fallback |
| --- | ---: | ---: | ---: | ---: |
| GPT-4o | 59.25% | 60.81% | 1.2975 | 60.81% |
| Claude 3.5 Sonnet | 85.50% | 86.69% | 1.1000 | 76.45% |
| DeepSeek-V3 | 78.25% | 83.61% | 1.1775 | 77.95% |
| DeepSeek-R1-0528 | 96.50% | 96.50% | 1.0000 | 87.25% |

All four GPT fallback columns use the same 1.2975 logical calls per task. GPT-to-R1 lifted expected full-suite success by 26.44 percentage points versus repeating GPT. Of the 40 tasks, 14 improved and 26 tied. Every dispatched R1 answer improved the public check vector, but a public improvement can still fail the official suite. The route called the R1 checkpoint on 29.75% of requests and scored 9.25 points below R1 direct. This does not price the tradeoff.

All 400 R1 transfer programs passed all published examples, including 14 official failures. Starting with R1, none of the repeat or cross-checkpoint policies made a second call. The recorded R1-plus-Claude pair ceiling was 98.25% and the R1-plus-R1 ceiling was 98.28%; neither was observable through these examples. An alternate checkpoint cannot help unless the caller detects an opportunity and selects a better answer.

The first two checkpoints' transfer outcomes were already published. Decisions were fixed using calibration before executing the two additional checkpoints' transfer programs. These 2023 tasks predate the checkpoint releases.

## Reproduce

From this directory, use the cache and pinned dependency setup in [the first comparison](README.md). Only the V3 (4 MiB) and R1 (8 MiB) immutable prefixes are additionally required. Each fetched range is checksum-verified. No model weights or raw generated programs are committed.

```sh
python3 -B archive.py "$cache" --larger
python3 -B grade_examples.py "$cache" --larger original | cmp - large-calibration.jsonl
node partner-replay.mjs fit | cmp - partner-fit.json
python3 -B grade_examples.py "$cache" --larger disjoint | cmp - large-transfer.jsonl
node partner-replay.mjs score | cmp - large-results.json
node --test partner-replay.test.mjs example-replay.test.mjs replay.test.mjs
```

[DeepSeek-V3 submissions](https://github.com/LiveCodeBench/submissions/blob/6ca212e9c2039373f6e5069d37ffa9db66e23736/DeepSeek-V3/Scenario.codegeneration_10_0.2_eval_all.json) · [DeepSeek-R1-0528 submissions](https://github.com/LiveCodeBench/submissions/blob/6ca212e9c2039373f6e5069d37ffa9db66e23736/DeepSeek-R1-0528/Scenario.codegeneration_10_0.6_eval_all.json)
