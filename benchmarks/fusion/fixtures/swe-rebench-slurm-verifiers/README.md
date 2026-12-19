# When the scheduler returns the right state through a different command

On the sixth frozen repository, GPT-6.3 Astra made SkyPilot's job poll work on older Slurm by removing `--only-job-state` everywhere. All 12 state and error checks passed. Modern Slurm also lost the optimized query the original source documented. The upstream grader requires the fast query first and a portable retry when the option is rejected. [SkyPilot repair](https://github.com/skypilot-org/skypilot/pull/8908) · [Frozen cohort](../swe-rebench-frontier-escalation/cohort.json)

| Program | State or error / 12 | Modern scenarios using fast query / 6 | Released target / 1 | Preservation / 27 |
| --- | ---: | ---: | ---: | ---: |
| Unmodified SkyPilot | 6 | 6 | 0 | 27 |
| Astra direct | 12 | 0 | 0 | 26 |
| Astra neutral second look | 12 | 0 | 0 | 26 |
| Astra after DeepSeek critique and traces | 12 | 0 | 0 | 26 |
| Upstream reference | 12 | 6 | 1 | 27 |

The three Astra programs have identical module bytes. The full SkyPilot package and the released pytest module ran once per distinct program under Python 3.12.16 on macOS. The 31 collected nodes represent 28 scored labels and one additional unscored failure common to all three programs. Three parametrized nodes map to the same released label under the published whitespace-based log parser. Their individual outcomes agree. The unscored failure is the unrelated GRES expansion test. Its outcome remains in the CSV.

## What the verifiers saw

The writer saw the issue and localized source. Independent selectors saw the same candidate and menu and could each pick up to three scenarios per ballot. The deterministic three selected one parent failure. Shared Astra and the second Astra each found two. Together their four distinct cases found three, equal to the fixed six on this parent. DeepSeek V4 Pro with reasoning disabled returned six distinct valid IDs, exceeding the allowance. Its ballot and the mixed pair remain unscored. All selections and the decision to skip a revision on a perfect state/error score were frozen before opening the release. No selector could detect the candidate's command regression using the primary outcome alone.

In a separate development comparison after unsealing, the reviewer received the source, patch and paired old/modern transcripts. It saw the matching state and reported no material regression. The writer received either a neutral revision request or both the exact critique and transcripts. Both returned the first patch again. The models did not receive the reference or release labels. This follow-up measures a combined intervention on one known issue. The seven calls cost $0.056356 at observed model tariffs.

## Replay

Run `python3 -B replay.py` and `python3 -B -m unittest discover` here. The recording contains the actual argv, state or error, and expected outcome for every case on each distinct program. Counts of optimized queries describe command selection. Scheduler load and elapsed query time were unmeasured.

To regenerate observations, use a disposable upstream checkout at the base in `run.json` with SkyPilot's Python dependencies installed. Leave its source pristine for `parent`, or apply `direct.patch` or `reference.patch` from the base. Run `python3 -B replay.py --verify direct --checkout /path/to/skypilot` with the corresponding actor. The command checks the module digest and reruns the real adaptor method with a simulated command runner. Scenarios cover Slurm 20.11.7 and 25.05.0 with running, pending, empty, invalid-job, persistent outage and one-shot outage responses. A retry of a valid transiently failing query would mask the original error. No scheduler was started. [20.11 option parser](https://github.com/SchedMD/slurm/blob/slurm-20-11-7-1/src/squeue/opts.c) · [25.05 option parser](https://github.com/SchedMD/slurm/blob/slurm-25-05-0-1/src/squeue/opts.c)

For the released grades apply the pinned dataset row's `test_patch` and run `python -m pytest -n 0 --no-header -rA --tb=line --color=no tests/unit_tests/test_sky/adaptors/test_slurm_adaptor.py`. Score the pytest summary against that row's target and preservation lists. The released fallback test supplies an unsupported-option error on the first mocked call and PENDING on the second. The portable-only solution therefore fails it even though it returns the expected state on our simulated old scheduler. SkyPilot patch excerpts are distributed with the accompanying upstream license. [Pinned dataset release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39)
