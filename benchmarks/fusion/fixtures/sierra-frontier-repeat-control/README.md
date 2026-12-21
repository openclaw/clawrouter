# Does a second frontier model add more than a second attempt?

Sierra ran Claude Opus 5 and GPT-5.6 Sol four times on each of 97 banking knowledge simulations. All 97 full task definitions and all simulation settings except the agent configuration match across the releases. Both use benchmark 1.0.1, AllTools retrieval, a GPT-5.2 simulated user and seed 300. Opus used max reasoning and GPT used xhigh. This gives a matched comparison for two models GitHub discussed in its Fusion evaluation. These simulation outcomes do not reproduce GitHub's routing or software-engineering evaluation. [Sierra submissions](https://github.com/sierra-research/tau2-bench/tree/9daa383b5fe51615248e320759c86a9e100ba5fa/web/leaderboard/public/submissions) · [GitHub's engineering report](https://github.blog/ai-and-ml/github-copilot/project-hydrafusion-frontier-quality-via-multi-model-orchestration/)

| Average success (%) | All 97 tasks | 75 tasks with all eight rewards |
| --- | ---: | ---: |
| One Opus | 48.71 | 52.00 |
| One GPT | 42.53 | 48.67 |
| Perfect choice of two Opus attempts | 58.25 | 62.22 |
| Perfect choice of two GPT attempts | 53.26 | 58.00 |
| Perfect choice of one of each | 59.97 | 63.89 |

Each comparison weights tasks equally. Draw two distinct trial indices from the four recorded attempts. The chooser gets credit if either entire simulation succeeds. The mixed pair gained **1.72 percentage points over two Opus attempts** (task-bootstrap 95% interval −2.06 to +5.67). It helped on 14 tasks, tied on 61 and hurt on 22. Across fully graded tasks the gain was 1.67 points (−2.56 to +6.33). Pairing equal indices or sampling indices independently gives mixed ceilings of 60.31% and 60.05% across all tasks. These are retrospective upper bounds on selecting unchanged attempts. The benchmark supplies no chooser that knows the hidden reward.

**A switch that can be decided at run time.** GPT recorded 41 infrastructure errors across 388 attempts. Treat those attempts as undelivered for the operational comparison. Starting a second simulated episode only after such an error gives 45.19% success with GPT again and 46.48% with Opus. Both spend 1.106 episodes per task in expectation. Switching gains 1.29 points over retrying GPT (−0.60 to +3.52). A single Opus episode already reaches 48.71%. All Opus attempts ended normally, so an error-triggered switch from Opus has no opportunity to fire. Some GPT attempts lack cost records. Episode counts do not establish token or dollar parity.

**Missingness.** Of 388 attempts per model, Opus logged 189 successes and 199 graded failures. GPT logged 165 successes, 182 graded failures and 41 ungraded infrastructure errors. Preserve nulls in the table. Zero operational utility for an undelivered attempt measures availability as well as capability. Restricting to fully graded tasks selects a different population. Task-level resampling does not capture changes across runs, evaluators or domains. Each hypothetical restart begins a fresh simulation with a distinct trial index. A live retry with persistent state would require separate validation.

## Reproduction

From this directory, run:

```sh
python3 -m unittest test_score
python3 score.py
python3 build.py /path/to/uncompressed-inputs /path/to/rebuilt.csv
cmp trials.csv /path/to/rebuilt.csv
```

[inputs.json](inputs.json) gives the four public sources and SHA-256 digests of their decoded JSON. The leaderboard serves some JSON with gzip content encoding. [protocol.md](protocol.md) records the order of decisions. [trials.csv](trials.csv) contains digest-only task identifiers, trial indices, termination reasons and reward bits from [Sierra Research's public benchmark](https://github.com/sierra-research/tau2-bench). No inference or network access is needed to score the included table.

## GPT-5.5 xhigh and Claude Opus 5 max

Across all 97 banking tasks, one Opus attempt succeeded 48.71% of the time and one GPT-5.5 attempt succeeded 44.33%. A perfect chooser of one attempt from each model reached 59.19%. A perfect chooser of **two Opus attempts already reached 58.25%**. At two attempts per task, the family change added 0.95 percentage points (task-bootstrap 95% interval −3.26 to +5.67). Its average ceiling rose on 11 tasks, tied on 62 and declined on 24. This estimates what choosing between complete recorded attempts could achieve with access to their grades. It does not measure a real chooser, critique or revision.

We applied the same distinct-trial rule and reused the same scorer. Two GPT-5.5 attempts lacked a grade after an infrastructure error and counted as undelivered. On the 95 fully graded tasks the mixed ceiling was 59.47% against 58.42% for two Opus attempts (difference +1.05 points, interval −3.42 to +5.88). The experiment matches the number of attempts; it does not establish equal token spend or latency. This is an exploratory secondary comparison on the same task suite.

To reproduce, save the compressed Sierra indexes as `claude-opus-5_sierra_2026-08-04-bank-index.json` and `gpt-5-5_sierra_2026-05-05-bank-index.json` in one directory without decompressing. Run `python3 -B gpt55.py INDEX_DIRECTORY` here. The script verifies the pinned bytes, task definitions, and non-agent simulation settings. It requires no model credentials. [Opus 5 bank index](https://sierra-tau-bench-public.s3.us-west-2.amazonaws.com/submissions/claude-opus-5_sierra_2026-08-04/trajectories/banking_knowledge/results.json) · [GPT-5.5 bank index](https://sierra-tau-bench-public.s3.us-west-2.amazonaws.com/submissions/gpt-5-5_sierra_2026-05-05/trajectories/banking_knowledge/results.json)
