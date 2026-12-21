# Should the second frontier attempt use a different family?

The [supplement to Why LLM Routing Is Hard](https://arxiv.org/src/2612.26120v1/anc/README.txt) releases per-model predictions and success counts. The [earlier two-model comparison](frontier-repeated-runs.md) covered Opus and GPT. This follow-up includes all four configurations on the same 25 breadth-test SWE-bench Verified issues. Some outcomes of two configurations were known when this analysis was specified. This is a retrospective reanalysis.

Freeze these policies before opening the four-way results. Rank the four models by the source's published per-task predicted success, breaking ties in fixed order Opus 5.5, GPT-6.1 Sol, Kimi K3.1 Pro and DeepSeek V4.1 Flash. Compare the forecast winner once, two different attempts by the forecast winner, and one attempt each by the forecast winner and runner-up. Enumerate every fixed same-family repeat and every fixed mixed pair as controls. Keep every primary breadth issue. Exclude the duplicate and selectively repeated blocks.

For a same-family pair, sample two distinct archived attempts without replacement. For a mixed pair, average uniformly over the Cartesian product of the two families' independent attempt indices. The per-task fractions are exact for these sampling rules; the archive does not release aligned run identities. Derive mass for both correct, one correct, and neither. Report expected selected success for a hypothetical selector that chooses the passing patch on 50%, 75% or 100% of disagreements. Report the break-even accuracy needed to exceed the stronger of the best fixed single model and always keeping the forecast winner. If perfect selection cannot cross that benchmark, record it. Also compare the two forecast policies at every selector accuracy in [0,1].

All policies use the source's published predictions or fixed model identities. No response text, inference, new model, or grader is available. The 100% column is a coverage ceiling. No column establishes a deployable verifier. Different model tariffs and attempt lengths preclude an equal-cost claim. Report how many tasks rank different families first and how many distinguish the pair choices.

## Results

The released forecasts rank Opus first and DeepSeek second on all 25 issues. The ranking degenerates to a fixed pair. It has higher perfect-selection coverage than two Opus attempts on three issues and ties on 22. Seven issues have a different distribution of jointly passing and discordant attempts.

| Candidate supply | One attempt | Random choice of two | 75% correct on disagreements | Perfect choice |
| --- | ---: | ---: | ---: | ---: |
| Opus, then Opus | 88.00% | 88.00% | 89.33% | 90.67% |
| Opus and DeepSeek | — | 89.33% | 92.67% | 96.00% |
| DeepSeek, then DeepSeek | 90.67% | 90.67% | 94.00% | 97.33% |
| Opus and GPT | — | 84.67% | 86.33% | 88.00% |

The Opus–DeepSeek pair needs **more than 60%** correct selection on discordant pairs to beat the strongest observed single model, DeepSeek at 90.67%. It beats two Opus draws whenever selection accuracy exceeds one third. Two DeepSeek attempts, however, have the same discordance rate as the mixed pair and a higher both-pass rate. They lead by 1.33 percentage points for every common selector accuracy, including perfect selection. Model-specific grader accuracy could differ.

A perfect choice over two existing attempts can therefore improve coverage on this frontier cohort. At each of the three reported selector accuracies, the strongest equal-call control is two DeepSeek attempts. No selector was run on actual candidate patches. The sample covers 25 issues and reuses published predictions. The source reports that held-out counts were visible before freezing. Test-head selection of the best fixed single is a descriptive reference only.

[All ten fixed pairs and both ranked policies](ranked-partners.json) include exact fractions for both-pass, discordant and neither-pass outcomes. To reproduce, obtain the [pinned source CSV](https://arxiv.org/src/2612.26120v1/anc/heldout_task_summaries.csv) and run:

```sh
python3 -B ranked_partners.py heldout_task_summaries.csv | diff - ranked-partners.json
python3 -B -m unittest -q test_ranked_partners
```
