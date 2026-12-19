# Does adding GPT give Claude a better second attempt?

The supplementary release for [Why LLM Routing Is Hard](https://arxiv.org/abs/2612.26120) reports repeated SWE-bench Verified attempts by Claude Opus 5.5 at high effort and GPT-6.1 Sol at medium effort. We compared those two configurations on the breadth cohorts. We used only the published binary development outcomes and the per-task held-out success counts. No inference was required.

| Cohort | Issues | Opus once | GPT once | Opus twice, perfect choice | GPT twice, perfect choice | One of each, perfect choice |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Development training | 68 | 94.12% | 83.82% | 94.12% | 85.29% | 94.12% |
| Development validation | 21 | 90.48% | 76.19% | 95.24% | 80.95% | 91.67% |
| Held-out breadth | 25 | 88.00% | 81.33% | 90.67% | 84.00% | 88.00% |

On the 25 held-out issues, every task on which GPT sometimes succeeded was already solved by Opus on all three attempts. GPT could therefore add zero solves to an Opus attempt even with perfect selection. A second Opus attempt could recover some failures on two issues. Both were in the same anonymized task group. This measurement covers two independently generated candidates; it cannot bound a critic that changes the patch.

Cost changes the comparison. Across all 89 development tasks, the mixed pair had a 93.54% ceiling against 94.38% for two Opus runs and 93.26% for one Opus run. Its mean published relative cost was 1.31, against 2.00 and 1.00 respectively. That makes the mixed pair about 34% cheaper than two Opus runs, before selection. The release omits absolute dollar costs and selector overhead. It also omits individual held-out responses and paired replicate identities. The authors report that test counts were visible before freezing. [Supplementary methods and provenance](https://arxiv.org/src/2612.26120v1/anc/README.txt)

## Reproduce the arithmetic

Use [development episodes](https://arxiv.org/src/2612.26120v1/anc/development_episodes.csv) with SHA-256 `83017560499d2d48a1351736c12ff947e9628a26008ba764a9001cd5b645d1b4`. Keep `benchmark == "SWE-bench Verified"`, `stage == "main_breadth"` and configs `Opus 5.5` and `GPT-6.1 Sol`. Group by split and task ID. Both models have two distinct replicates for each task. For [held-out task summaries](https://arxiv.org/src/2612.26120v1/anc/heldout_task_summaries.csv), SHA-256 `1209504d38212e12584e0ada1e5934cad603ff0760e7514c15d2c1302160c498`, keep the same benchmark and only `block == "breadth test tasks"`. The release repeats these tasks in another block. The 25 unique held-out tasks are disjoint from the 89 development tasks. Each held-out rate matches an integer count out of three when rounded to the four decimal places supplied.

For one issue, let `p` and `q` be the observed success fractions. The mixed ceiling averaged over every cross-model pair is `1 - (1-p)*(1-q)`. For the same model, draw two **distinct** attempts. With `k` successes among `n` attempts, its ceiling is `1 - (n-k)*(n-k-1)/(n*(n-1))`. Average the results equally over issues. The development cost of an attempt is its published `relative_cost`; add the two candidate costs before averaging.
