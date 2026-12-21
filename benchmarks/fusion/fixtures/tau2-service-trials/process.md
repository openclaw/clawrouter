# Can tool outcomes break a tie between strong service agents?

When three independent Claude Opus 4.5 retail runs lacked a matching pair of complete action proposals, choosing by observable tool outcomes raised overall success from 85.75% to 88.60%. It rescued 17 decisions and spoiled four. Three Qwen 397B runs reached the highest retail score at 91.23%. In both domains the mixed panel lost accuracy with the same tie-break. The experiment supports a retail repeat workflow and leaves the general heterogeneous routing claim open.

| Domain | Readers in source order | Single % | Agreement % | Process % | Hybrid % | Oracle % | Hybrid gain vs agreement, pp [95%] | Rescues/losses | Dialogues, agreement → hybrid | Agent tokens, millions |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| retail | Qwen / GPT / Opus | 84.43 | 89.69 | 87.06 | 89.25 | 96.27 | -0.44 [-2.63, +1.75] | 9/11 | 1077 → 1114 | 78.19 → 80.30 |
| retail | Qwen 397B ×3 | 84.43 | 89.47 | 90.13 | 91.23 | 96.49 | +1.75 [-0.22, +3.73] | 14/6 | 1025 → 1071 | 91.27 → 94.54 |
| retail | GPT-5.2 high ×3 | 81.58 | 87.06 | 88.16 | 89.69 | 95.83 | +2.63 [+0.00, +5.26] | 20/8 | 1081 → 1118 | 62.44 → 64.20 |
| retail | Opus 4.5 high ×3 | 79.61 | 85.75 | 86.40 | 88.60 | 95.39 | +2.85 [+0.22, +5.48] | 17/4 | 1041 → 1098 | 72.19 → 75.90 |
| airline | Qwen / GPT / Opus | 81.50 | 86.50 | 79.50 | 84.00 | 94.00 | -2.50 [-9.00, +3.00] | 6/11 | 491 → 513 | 37.41 → 40.17 |
| airline | Qwen 397B ×3 | 81.50 | 83.50 | 80.50 | 83.00 | 89.00 | -0.50 [-4.50, +3.50] | 5/6 | 489 → 519 | 52.44 → 55.18 |
| airline | GPT-5.2 high ×3 | 83.00 | 85.50 | 80.00 | 86.00 | 89.00 | +0.50 [-1.50, +3.00] | 2/1 | 449 → 471 | 24.12 → 25.44 |
| airline | Opus 4.5 high ×3 | 84.00 | 87.50 | 85.50 | 88.00 | 92.50 | +0.50 [-2.50, +3.50] | 4/3 | 454 → 501 | 30.73 → 34.65 |

Each retail row contains 456 decisions on 114 tasks. Each airline row contains 200 on 50. Model draws and simulator seeds are the same within each row's comparisons. Use the oracle only to measure how often at least one of the three runs succeeded. Its use of final grades makes it unavailable to a caller.

## How selection works

The agreement control keeps the original trajectory unless both peers propose the same complete alternative. The process arm picks the highest linear score. The hybrid honors any matching pair of complete proposals, then uses the process score if all pairs fail to match. Null proposals abstain. Source order breaks ties. A complete agreement between the first two lets the hybrid skip the last run. All usage counts sum the simulated dialogues that policy would request in the listed order. The process-only arm always reads three. A successful tool reply establishes that an operation executed; it provides no guarantee the customer requested it.

Eight bounded features describe successful domain writes (any, count, unique types), failed writes, successful and failed read-only calls, completed handoff, and assistant turns. Tool results are joined to assistant requests by call ID. The fitter estimates within-task differences in archived native reward across all 66 pairs of 12 old-release trials, with a fixed 0.01 ridge penalty. Runtime selection sees only the feature vector and proposal identity. No task text, evaluator annotations, model identity, prices or modern rewards enter the score.

For each domain, SHA-256 of the UTF-8 string `domain/task-id`, interpreted as an unsigned big-endian integer modulo five, assigns each task to a fold. Fit on the four other old-release folds and apply to corresponding held IDs in the newer release. Each task appears once in evaluation, with four cyclic trial assignments that reuse observations. Intervals resample tasks with their four rotations together (5,000 draws), condition on the fitted scores, and are unadjusted for the eight comparisons. Prior research used these public tasks. This is retrospective cross-model transfer, with no independent fresh task family or live inference. The previous calibration split and mixed source order differ; compare selectors within each row.

## Why try this

GitHub's HydraFusion includes a critique policy where the original model revises its draft after review. The General AgentBench authors observed unused best-of-N headroom even with a larger pointwise judge. Neither result establishes that a generic judge can recognize a correct customer-service action. [GitHub's HydraFusion report](https://github.blog/ai-and-ml/github-copilot/project-hydrafusion-frontier-quality-via-multi-model-orchestration/) · [Benchmark Test-Time Scaling of General LLM Agents](https://arxiv.org/html/2602.18998v1#S4.SS3)

PolicyGuard checked proposed actions against the customer dialogue and applicable policy before execution. On its four-trial airline evaluation, GPT-5.4's all-four success rose from 46% alone to 52% with a mini verifier and 58% with the larger verifier. Most of the paired improvement was on requests that required a refusal. The archive replay here selects whole completed sandbox runs; pre-action critique and subsequent revision require a separate experiment. Historical evaluator changes can also affect rankings. We use the native grades in each pinned release. [PolicyGuard](https://arxiv.org/html/2606.29225v1#S4.SS5) · [Evaluator audit](https://arxiv.org/html/2611.04399v1#S3.SS4)

## Reproduce

Point the following command at the six [paper files](paper-files.json) and six [frontier files](frontier-files.json) in one directory. The existing loaders verify content and per-release simulator compatibility. Qwen prices are missing. Token totals are recorded agent input plus output; counts include the entire chosen and consulted sandbox trajectories. No tools are replayed against a shared customer state.

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/process_transfer.py /path/to/archives
```
