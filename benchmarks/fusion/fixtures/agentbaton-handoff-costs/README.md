# Can a handoff beat whole requests at the same average cost?

On DeepSWE v1.1, AgentBaton reports that Claude Opus 5 starting a task and GPT-5.6 Luna finishing it solved 76.1% at $2.92 in mean API cost. At that budget, the best task-blind mixture of the seven fixed workers in the same table reaches an expected 67.94%. Allowing fixed reasoning-effort choices from the separate effort sweep narrows the gap. On Terminal-Bench 2.1, fixed GPT-5.6 Sol beat that handoff and cost less. [AgentBaton, main results](https://arxiv.org/html/2610.35959v1#S4.T3) · [Reasoning-effort sweep](https://arxiv.org/html/2610.35959v1#A4.T6)

| Panel | Opus → Luna score | Mean API cost/task | Best whole-request control under that budget | Difference |
| --- | ---: | ---: | --- | ---: |
| DeepSWE, main | 76.1% | $2.92 | 58.20% Kimi K3 and 41.80% Luna, expected 67.94% | +8.16 pp |
| DeepSWE, effort sweep | 76.1% | $2.92 | 93.30% Sol xhigh and 6.70% Kimi max, expected 71.82% | +4.28 pp |
| Terminal-Bench, main | 86.5% | $1.17 | Sol alone, 87.6% at $0.97 | −1.10 pp |

Using the published values, seven of eleven handoffs beat this budget control in the DeepSWE main panel and four of eleven in Terminal-Bench. On the effort sweep, 22 of 33 did. After giving the controls the most favorable rounding within the last displayed digit and the handoff the least favorable accuracy, the counts are seven, three and 21. Those margins describe display precision. The paper's aggregate cells supply no paired per-task uncertainty for these comparisons.

## How the comparison works

A model and fixed effort together define one fixed configuration. First try each fixed configuration affordable at the handoff's mean cost. Then try every cheaper/dearer pair that brackets that budget. Select a proportion before seeing the task. Its expected success and cost are the weighted averages of the two observed means. With a single expected-cost ceiling, the optimum needs at most two fixed configurations. The control may spend less if a cheaper single is better. This is an average portfolio bound. Individual requests can exceed that average.

The scorer finds the best such control on the reported suite itself. These are retrospective expectations under the reported task distribution. They are distinct from new trials or a calibrated production policy. The main study and effort sweep have some different solo results, so their fixed workers stay in their own panels. Qwen's published solo API cost of $0 does not include a local hardware price. Costs are historical and denominator, latency and infrastructure details have not been independently reproduced.

For a prospective test, fix the worker pool, reasoning efforts and handoff decision before opening evaluation results. Compare strong-only, cheaper-only, the same strong worker resuming at the same handoff boundary, and the cheaper worker taking over. Transfer the workspace and task evidence identically in both continuation arms. Use a gate observable before handoff, such as a candidate artifact and a completed task check. Report task success, the full cost of both stages including the detector, and latency on the same requests.

## Reproduce

Python 3.10+ and the standard library suffice. From this directory:

```sh
python3 score.py
python3 -m unittest test_score
python3 build.py "$AGENTBATON_V1_HTML" "$OUTPUT_CSV"
cmp "$OUTPUT_CSV" observations.csv
```

The input to the optional rebuild is the HTML of the linked v1 paper. The CSV contains 89 measured numerical observations from Tables 3 and 6. The scorer compares 55 handoff settings with fixed controls from the same table and suite. It does not reconstruct trajectories or infer task-level wins from rounded percentages.
