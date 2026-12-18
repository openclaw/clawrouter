# Does a worker’s passing test identify the better frontier patch?

On 30 Python issues, taking the peer patch when only its worker recorded a green pytest run solved 122 of 150 rotations. Keeping the Opus primary solved 123. The mixed selector switched 12 times, with zero rescues and one regression. With Sol first, it solved 110 of 150, the same as standalone Sol, with two rescues and two regressions. The five rotations per issue reuse the same attempts.

## How much improvement was available?

The table averages **perfect selection** over every pairing of archived attempts on each issue. It gives each issue equal weight. Two Opus draws use the 20 ordered pairs of distinct attempts. Opus and Sol use all 25 cross-family pairs. The selector would need the official grade to attain these ceilings. They describe candidate supply, separate from the quality of any implemented ranking rule.

| Archived scope | Issues | Single Opus | Two Opus, perfect selection | Opus + Sol, perfect selection |
| --- | ---: | ---: | ---: | ---: |
| Selected Spring Python panel | 30 | 82.0% | 85.7% | 83.6% |
| Full Spring Python cohort | 110 | 62.0% | 67.2% | 63.8% |
| Full July cohort, five languages | 111 | 63.4% | 68.8% | 74.8% |
| July Python subset | 20 | 53.0% | 62.0% | 64.0% |

The earlier July replay reported the mixed ceiling on its full cohort. Extending the same calculation across the Spring cohort reverses the ordering, even when July is restricted to Python. On the selected panel, a chooser restricted to the mixed drafts would have to pick the correct patch on 86.5% of pairs where exactly one solves to tie standalone Opus. The analogous July threshold was 52.3%. The Spring panel and July Python subset are contained in their respective full cohorts. Equal draw counts leave differences in tokens, latency, and cost uncontrolled.

## Reading the workers’ terminal evidence

We selected 33 public issue descriptions across 24 repositories covering scientific Python, serialization, display, and packaging. Three issues had mismatched agent prompts. The remaining 30 issues across 23 repositories have five canonical attempts from Claude Opus 5 and five from GPT-5.6 Sol with the same issue text. Prior studies had already examined aggregate grades from these cohorts.

Both attempts were available to the selector. For each anchor index, we paired the next index modulo five from the same or the other family. A strict initial reader missed all Opus observations because many workers merged stderr and piped pytest output through tail. We froze a reader for those shell forms before joining grades. It reads the last interpretable pytest summary from recorded tool results and marks common explicit test filters. It found interpretable summaries on 124/150 Opus and 56/150 Sol attempts. Worker-chosen test files, later edits and truncated output limit what a recorded pass establishes. An unknown means the reader lacked usable evidence.

With Opus first, requiring an unfiltered green peer result solved 121/150 with zero rescues and two regressions. With Sol first the rule solved 110/150, with one rescue and one regression. A second Opus draw using the ordinary green signal solved 123/150. The accompanying CSV contains the 300 canonical trajectory IDs and observations. Official grades come from the separate, existing runner-evidence projection. All individual grades and terminal observations were checked against the source archive.

Run the replay from this directory with `python3 -B terminal_outcomes.py`. To re-extract a row from a decoded canonical trajectory, run `python3 -B terminal_observer.py trajectory.json`. The observer reads recorded events without executing their commands. The focused regression tests run with `python3 -B -m unittest test_terminal_outcomes`.

The derived observations use the pinned Nebius SWE-rebench trajectories, licensed CC BY 4.0. The full-cohort comparison uses the existing revision-pinned grade projection. [Spring source](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Original cross-cohort projection](runner-evidence.csv)
