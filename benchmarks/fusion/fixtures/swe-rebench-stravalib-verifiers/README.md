# Frontier verification of a client's two cooldown windows

A GPT-6.3 Astra writer repaired the Stravalib client on fixed cohort slot four. Its patch passed both released targets and all 26 preservation tests. A separate Astra call chose three checks that exposed **both** failure modes on the unmodified client. The fixed three-case suite exposed one. The real repair and upstream reference passed every check. A cross-family comparison was interrupted by a DeepSeek output-cap overrun. [Upstream fix](https://github.com/stravalib/stravalib/pull/709) · [Fixed cohort](../swe-rebench-frontier-escalation/cohort.json)

| Suite | Scenarios | Parent failures | Priority modes exposed | Writer failures |
| --- | ---: | ---: | --- | ---: |
| Fixed three | 3 | 1 | low | 0 |
| Astra verifier | 3 | 2 | low, medium | 0 |
| Fixed six | 6 | 2 | low, medium | 0 |
| Complete grid | 288 | 47 | low, medium | 0 |

Each scenario went through the pinned client's real response-header handler twice, with read-specific GET headers and general POST headers. The harness supplied the two reset clocks and intercepted the duration passed to sleep. It made no Strava requests. The unmodified low-priority client let a generous daily allowance mask a tight short window in 22 scenarios. The medium-priority client failed to account for the daily window in 25 scenarios. The Astra verifier chose the late-day short-window case and inputs on either side of the half-daily-quota boundary. Both reference and writer matched the issue's cooldown contract in all 576 method observations.

**What happened to the paired comparison.** The first Astra verifier and both prospective pools shared the same frozen writer output. DeepSeek V4 Pro returned HTTP 200, but the gateway reported 13,303 output tokens against the 650 requested using `max_completion_tokens`. The legacy catalog omitted the endpoint's `max_tokens` wire declaration. The benchmark computed $0.053810 against a $0.008258 reservation and stopped before exposing DeepSeek's choices or dispatching the second Astra verifier. Both dispatched usage records were matched. Neither pool has a measurable score. The gain above is in coverage of an actual parent bug by one same-family verifier. It gives no heterogeneous fusion uplift.

**Cost and scope.** Writer $0.011888, first verifier $0.010232, DeepSeek $0.053810, a total of $0.075930 at catalog tariffs. Gateway policy recorded $0.003 separately. A human localized the source; all model choices were frozen or recorded unavailable before test labels and reference code were opened. Released pytest nodes ran on native macOS under Python 3.12.16. [Pinned task release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39)

## Replay

Run `python3 -B score.py` and `python3 -B -m unittest discover` in this directory to inspect the frozen outcomes. The CSV records actual cooldowns for both HTTP methods in every case. Each program's digest binds every numeric measurement, method and scenario ID. The full observation files contain synthetic numeric inputs and durations. All 28 released node IDs and their independent grades appear in `released.csv`.

For a fresh runtime check, use a disposable Stravalib checkout at the base in `run.json` with the package's Python dependencies. Apply the output of `python3 -B score.py --patch` to obtain the writer's edit, or apply the pinned release row's solution patch for the upstream reference. Check the module SHA-256 against the actor's source identity. Then run `python3 -B quota_probe.py /path/to/checkout > observations.json` and `python3 -B score.py --verify direct observations.json` (use `parent` or `reference` as appropriate). Apply the release row's `test_patch` to reproduce the released pytest grading. The frozen family selection and task-specific rules are in `design.md` and `protocol.md`.
