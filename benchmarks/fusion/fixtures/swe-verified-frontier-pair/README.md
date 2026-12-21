# How much could a Claude and GPT selector recover?

This offline benchmark pairs the published Claude Opus 4.6 and GPT-5.2 high submissions to SWE-bench Verified. Both used mini-SWE-agent 2.0.0, one attempt per issue, on the same 500 instances. Model-specific inference settings and run costs differ. The inputs contain verdicts, API call counts and cost. The replay uses no trajectories, patches or model calls.

| Outcome on all 500 | Issues |
| --- | ---: |
| Both solved | 335 |
| Only Claude solved | 43 |
| Only GPT solved | 29 |
| Neither solved | 93 |

Claude solved 378/500 and GPT solved 364/500. Selecting the correct existing answer on every disagreement would yield **407/500**. That is 29 extra solves over the stronger fixed submission. On these records a selector has to choose correctly on at least 44 of the 72 disagreements to beat 378. A new combined patch is outside this bound.

## Can observable signals close the gap?

Before looking at the records, we fixed a 60/40 split by instance ID and a repository-based rule. The hash split produced 300 training and 200 test tasks. The training winner is the default. Switch a repository to the other arm only when at least ten training tasks belong to it and the other arm leads there by two or more solves. No repository cleared that bar.

After inspecting aggregate scores, we froze two exploratory rules before looking at the association between call count and success. Each uses a model’s training distribution of API calls to rank the effort spent on a task. A cascade invokes the other agent above a learned effort percentile. A paired selector obtains both complete runs and selects the second when its effort percentile is lower by a learned margin. We fitted cutoffs on training tasks only. Both rules preferred to keep the training winner every time. The test split was already known in aggregate when these effort rules were proposed.

| Policy | Solved / 200 test tasks | Published attempt costs on test tasks |
| --- | ---: | ---: |
| Always Claude (training winner) | 143 | $118.43 |
| Always GPT | 144 | $104.84 |
| Repository rule | 143 | $118.43 |
| Call-count cascade | 143 | $118.43 |
| Call-count selector after both runs | 143 | $223.27 |
| Perfect hindsight selection | 161 | — |

The table sums the published costs of the attempts each policy would require. Replaying the records incurs zero inference charges. The 161 includes 126 tasks both models solved, 17 only Claude solved and 18 only GPT solved. A selector that gains one GPT-only task and loses one Claude-only task breaks even against Claude. Test-time execution evidence or stronger confidence signals remain unmeasured here.

## Independent multilingual replication

We froze the same scoring rules before opening the two SWE-bench Multilingual submissions. These are another 300 distinct issue IDs on mini-SWE-agent 2.0.0a0, with one published attempt per model and issue. Claude solved 216, GPT solved 200 and at least one solved 235. Of the 54 exclusive successes, 35 belonged to Claude and 19 to GPT.

First we transferred the Verified-fitted rules to the 118 multilingual test issues without updating their thresholds. Each kept Claude and solved 88. GPT alone solved 79; at least one solved 95. We then fitted exactly the same rule families on the separate 182 multilingual training issues:

| Policy fitted on multilingual training issues | Solved / 118 | Switched | Recovered vs Claude | Lost vs Claude | Historical attempt costs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Always Claude | 88 | 0 | 0 | 0 | $78.29 |
| Repository rule | 88 | 5 | 1 | 1 | $76.53 |
| Call-count cascade | 88 | 0 | 0 | 0 | $78.29 |
| Paired call-count selector | 88 | 5 | 0 | 0 | $144.25 |

The repository rule sent five RuboCop issues to GPT. It saved $1.76 in published attempt costs at the same total solve count, with one recovery and one regression. The paired selector learned a 0.5 effort-percentile margin and recovered two training issues. None of its five test switches changed the verdict. These estimates exclude orchestration overhead and represent single historical attempts.

## Reproduce

Use Python 3.10+ and the two original `per_instance_details.json` files. Download each once or supply a cached copy. The script enforces both SHA-256 digests, exact roster coverage and recorded results. Run from this directory.

```sh
python3 -I -B score.py /path/to/opus/per_instance_details.json /path/to/gpt/per_instance_details.json
python3 -I -B score.py verified-opus.json verified-gpt.json --multilingual multilingual-opus.json multilingual-gpt.json
python3 -I -B test_score.py
```

Sources at the pinned submission revision include the model metadata and per-instance outcomes. [Claude Opus 4.6 submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_claude-4-6-opus) · [GPT-5.2 high submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_gpt-5-2-high)

The optional multilingual mode verifies both additional file digests, checks that the 300 issue IDs are disjoint from the original 500, and reports the frozen transfer and separate fit. [Multilingual Claude submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/multilingual/20260213_mini-v2.0.0a0_claude-4-6-opus) · [Multilingual GPT submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/multilingual/20260213_mini-v2.0.0a0_gpt-5-2-high)

[Repeated attempts on xarray](xarray-repeated-runs.md) measure how much of a two-candidate ceiling a second run of the same model can recover. That cohort includes ten attempts per model and issue.

[Claude Opus 5.5 and GPT-6.1 Sol](frontier-repeated-runs.md) have repeated outcomes on 89 development and 25 held-out issues. The extra attempt's cost and recovery rate differ depending on which model takes it.

[Adding GPT-5.2 Codex](third-frontier.md) measures how often a third frontier attempt supplies a new passing patch and how an out-of-fold repository decision performs.

The [four-family partner comparison](ranked-partners.md) adds Kimi and DeepSeek, measures the accuracy required of a selector, and controls for a second attempt from each family.
