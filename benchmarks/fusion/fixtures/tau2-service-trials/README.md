# Do two peers beat two more attempts by the same service agent?

On 83 held retail tasks, a mixed panel scored **82.23%** native reward versus **80.12%** for three Claude 3.7 Sonnet attempts sharing the identical first simulation. On 42 airline tasks the mixed panel beat three Claude attempts, but three o4-mini attempts scored **66.07%**, ahead of the panel's **57.14%**.

| Domain | Single GPT / Claude / o4-mini | Three GPT / Claude / o4-mini | Mixed | Mixed minus strongest repeat |
| --- | --- | --- | ---: | ---: |
| Retail | 75.00 / 78.01 / 68.98% | 78.31 / 80.12 / 73.19% | 82.23% | +2.11 points |
| Airline | 58.33 / 50.00 / 63.10% | 58.93 / 48.81 / 66.07% | 57.14% | −8.93 points |

Both calibrated panels started with Claude. Against three Claude runs, retail gained on nine tasks, lost on six, and tied on 68. Its descriptive 95% paired task bootstrap interval was −1.20 to +6.02 points. Airline gained on ten and lost on three, but calibration had only eight tasks and chose a weaker incumbent. Against the strongest held repeat, the airline interval was −20.24 to +1.79 points. The bootstrap resamples tasks after averaging their four rotations. It conditions on this split, calibration order and archived draws.

## Count whole simulations and their internal costs

| Domain, panel | Full three-run count | Full archived agent + user cost | Early-stop run count | Early-stop archived agent + user cost |
| --- | ---: | ---: | ---: | ---: |
| Retail, Claude repeats | 996 | $347.82 | 794 | $278.97 |
| Retail, mixed | 996 | $164.20 | 826 | $152.42 |
| Airline, Claude repeats | 504 | $185.00 | 423 | $156.97 |
| Airline, mixed | 504 | $82.90 | 449 | $79.77 |

These are sums of the publishers' recorded historical estimates for the policy across all rotations. A single trace can contribute to multiple simulated decisions. They are neither new charges nor equal-token comparisons. For example, the 996 retail mixed simulations contain 12,745 agent turns with reported usage, versus 13,758 for three Claude runs. The replay reports agent and user estimates separately and provides the agent's input/output tokens. Three o4-mini airline runs had a full estimate of $30.75. Actual online latency and matched-dollar performance are unmeasured.

## Selection and scoring

The task split hashes domain and task ID, reserving 31 retail and eight airline tasks for calibration. Model preference is fitted to mean reward over four trials on those tasks. GPT-4.1 and Claude 3.7 Sonnet run at temperature zero; o4-mini uses high reasoning effort. Each rotation uses distinct trial IDs in positions one, two and three, cycling through the four IDs. Models share benchmark conditions and per-task trial seeds. Their interactions with the simulated user can still differ.

For each trial we hash the ordered list of proposed agent write operations and their typed arguments. Reads, calculations, tool outputs and free text are excluded. An explicit human handoff retains its place in the sequence and drops the summary wording. The comparison observes proposals, including attempted writes that may have failed. A peer can replace the entire first run only if the other two have the same nonempty proposal. If the first two already agree on a nonempty proposal, the selector skips the third and returns the first. Empty proposals supply no corroborating evidence. The selector receives no grade or expected action. We check exact parity with the full rule before scoring the selected original run. In retail, 31 replacements improved 17 outcomes, degraded three and tied on 11.

The [Sierra paper archives](https://github.com/sierra-research/tau2-bench/tree/9daa383b5fe51615248e320759c86a9e100ba5fa/data/tau2/results/final) supply the task definitions, sandbox dialogues, rewards, seeds and cost fields. The join verifies archive digests, matching task definitions, simulator parameters and seed maps, one run per task/model/trial, and the full four-trial panel. All 1,968 complete or terminated simulations are represented. No customer actions are executed here. A selected simulation includes its own customer dialogue and environment history. This benchmark measures retrospective selection among isolated runs; it cannot establish that an action is authorized or executable in a live customer conversation.

Place the six JSON files named in `paper-files.json` under CACHE. Run from the repository root:

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/study.py CACHE
python3 -B -m unittest discover -s benchmarks/fusion/fixtures/tau2-service-trials
```

The [397B and frontier transfer](frontier.md) repeats this comparison with three different checkpoints and checks all 24 trial assignments.

The [callback-order replay](order.md) checks when a third response can be omitted while retaining the same original answer.

The [execution-evidence transfer study](process.md) tests whether recorded tool outcomes can break disagreements on newer frontier-model runs.

The [released judge comparison](judges.md) replays actual pointwise verdicts on four Qwen 235B attempts, with candidate and judge token accounting.
