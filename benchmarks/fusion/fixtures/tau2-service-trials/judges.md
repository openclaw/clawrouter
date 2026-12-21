# Should another judge review the same service-agent attempts?

The General-AgentBench archive labeled GPT-5 selected a successful Qwen3-235B attempt in **46.0%** of decisions. The archive labeled self-choice scored **38.5%**. The paired difference was **+7.50 points** [95% task bootstrap +1.00, +14.33]. The external judge rejected more attempts. In a sequential caller, it used **52.6% more** combined recorded actor and judge tokens per decision. Requiring both judges to accept reached **46.67%**, just +0.67 points versus the external judge alone [−1.00, +3.00].

| Gate | Success | Attempts read per decision | Self / external judge calls per decision | Actor tokens per decision | Judge tokens per decision | Combined tokens per decision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First draw | 35.50% | 1.00 | 0.00 / 0.00 | 1,243,336 | 0 | 1,243,336 |
| Self-choice | 38.50% | 1.21 | 1.21 / 0.00 | 1,545,943 | 26,103 | 1,572,046 |
| External (GPT-5 label) | 46.00% | 1.95 | 0.00 / 1.80 | 2,381,926 | 17,240 | 2,399,166 |
| Both accept | 46.67% | 2.14 | 1.92 / 1.56 | 2,749,618 | 56,140 | 2,805,758 |
| Either accepts | 38.17% | 1.13 | 1.13 / 0.20 | 1,408,224 | 26,223 | 1,434,447 |

Every policy traverses the same candidate order. Accept the first attempt whose gate passes. If the first three fail, return the fourth without judging it. The two-judge gates consult self-choice first and short-circuit the second judge whenever possible. Selection sees only the two stored verdicts. Native rewards are read after selection. “Both” rescued 126 and lost 28 rotations relative to self-choice (+8.17 points [2.00, 14.50]); against external alone it rescued 12 and lost four. All 1,200 rotations reuse just 200 actor attempts on 50 tasks.

**Fixed pool control.** If all four attempts and one judgment per attempt are already purchased, the score difference between the single-judge policies is unchanged. Across the 50 distinct tasks, the shared actor pool used 248,667,272 recorded tokens. Each judging arm contributed 200 calls, with 4,302,346 reported tokens for self-choice and 1,918,275 for external judging. This is a capacity comparison between two equally sized, fully observed pools. A sequential caller can save substantial work by stopping early. Different tokenizers, tariffs and missing verified dollar charges preclude a dollar-matched claim.

| Domain | Tasks | First % | Self % | External % | Both % | Either % | At least one success % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| airline | 10 | 37.50 | 38.33 | 46.67 | 45.00 | 40.00 | 50.00 |
| retail | 20 | 58.75 | 64.58 | 67.50 | 70.00 | 62.92 | 85.00 |
| telecom | 20 | 11.25 | 12.50 | 24.17 | 24.17 | 12.50 | 35.00 |
| all | 50 | 35.50 | 38.50 | 46.00 | 46.67 | 38.17 | 58.00 |

With the four attempts in their original recorded order, first/self/external/both/either scored 38/40/50/50/42% respectively. The primary analysis enumerates all 24 permutations per task and averages within task before resampling 50 tasks, conditional on the published attempts and judgments. The three domain estimates have only 10–20 tasks each.

The self-choice arm approved 166/200 candidates. The external arm approved 96/200. Of the 80 candidates accepted only by self-choice, 22 had a successful native grade. Of the 86 accepted by both, 44 succeeded. Neither agreement nor a positive individual judgment establishes task completion.

## What the public records establish

The reader verifies ten Git tree IDs at the pinned author commit. It joins the 400 pointwise verdicts by task and pass, independently matches each of the 200 native rewards to the actor evaluation, checks the actor model identity `bedrock/qwen.qwen3-235b-a22b-2507-v1:0`, and validates prompt plus output tokens against each actor trace total. All 400 verdicts are explicit Correct/Wrong values with positive reported usage. [External verdicts](https://github.com/cxcscmu/General-AgentBench/tree/35f5c027c31ddcb3366b28674c6cb2957460c0e2/general_agent/traces/self-choice/Qwen3-235B_tau2bench_gpt5-judge/evaluations) · [Self-choice verdicts](https://github.com/cxcscmu/General-AgentBench/tree/35f5c027c31ddcb3366b28674c6cb2957460c0e2/general_agent/traces/self-choice/Qwen3-235B_tau2bench_selfchoice/evaluations) · [Actor records](https://github.com/cxcscmu/General-AgentBench/tree/35f5c027c31ddcb3366b28674c6cb2957460c0e2/general_agent/traces/parallel_scaling/Qwen3-235B_tau2bench_distraction_all)

The authors' service judge receives the task, tool descriptions and actor conversation. Separate grading code reads the native outcome. Reported judge tokens are the provider's aggregate `usage.total_tokens`. The archive directories name the judging arms but omit exact judge run configuration and input transcript hashes. The launcher has a model override and the Python runner has a GPT-4o fallback. The matched source records support a comparison of released judgments; they cannot authenticate which model handled each request. [Judge inputs and decoding](https://github.com/cxcscmu/General-AgentBench/blob/35f5c027c31ddcb3366b28674c6cb2957460c0e2/general_agent/source/self_choice/runner.py#L216-L284) · [Runner default](https://github.com/cxcscmu/General-AgentBench/blob/35f5c027c31ddcb3366b28674c6cb2957460c0e2/general_agent/source/self_choice/per_datapoint.py#L612-L621) · [Usage accounting](https://github.com/cxcscmu/General-AgentBench/blob/35f5c027c31ddcb3366b28674c6cb2957460c0e2/general_agent/source/llm_api/litellm_api.py#L713-L725)

The published paper includes broader cross-domain comparisons. This replay isolates its three service domains and applies a specified sequential gate. It selects archived outcomes and measures no live revision, service latency or new model spend. [General AgentBench paper](https://arxiv.org/html/2602.18998v1#S4.SS3)

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/judge_replay.py   /path/to/general_agent/traces/self-choice   /path/to/general_agent/traces/parallel_scaling/Qwen3-235B_tau2bench_distraction_all
```
