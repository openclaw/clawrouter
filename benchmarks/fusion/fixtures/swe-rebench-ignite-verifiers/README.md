# Can a frontier verifier catch an event filter that never fires?

On a real PyTorch Ignite feature, a GPT-6.3 Astra writer passed all 57 released tests after adding `ParamScheduler.attach`. A second Astra chose three executable checks. Both its checks and three fixed checks caught three of four deliberately faulty implementations. Exercising the engine before removing its handler raised detection to four of four for both suites. The later timing experiment reused their original choices. [Upstream issue and implementation](https://github.com/pytorch/ignite/pull/3532) · [Fixed cohort](../swe-rebench-frontier-escalation/cohort.json)

| Three-case suite | Original fault detection | After one epoch before removal | Mismatches on actual writer |
| --- | ---: | ---: | ---: |
| Deterministic | 3/4 | 4/4 | 0 in either suite |
| Independent GPT-6.3 Astra | 3/4 | 4/4 | 0 in either suite |
| Claude Opus 5.5 | unavailable | unavailable | unevaluated |

**Where the observation went missing.** Both suites chose a filtered event in conjunction with removing its handler. A successful removal before the engine starts prevents the broken filter from ever firing. The follow-up ran one epoch with the handler attached, removed it, then resumed the engine. The optimizer's learning rate and scheduler's call count exposed the dropped filter. The four calibration faults were written for this study. They measure verifier sensitivity. Neither the actual writer nor a second model introduced them.

**Setup.** This is slot three in a fixed sample of 24 repositories. The operator had seen the public issue before registration and localized the named file. The writer received its requested interface and two source windows. It passed the public default-registration check. The separate verifier received the public contract, frozen patch and a vocabulary of seven event kinds, three lifecycles and two history settings. It picked three scenarios before opening the released tests or running the full direct-candidate grid. Every check compared a real CPU SGD optimizer and Ignite Engine with manual registration on the same checkout. Both the original and follow-up grids matched on all 42 combinations on the model edit. The manual oracle must execute successfully in all cases.

**Released grades and cost.** On source pinned to `9c382b41dfd157a8a0845bf13f26d2c67b9c077d`, the parent passed 0/6 targets and 51/51 preservation nodes. The candidate and the upstream reference passed all 57. Native macOS, Python 3.12.16, torch 2.13.0 and Matplotlib 3.11.2. The localized writer and verifier cost $0.015344 and $0.006744 at catalog tariffs. The native Claude offer lacked the pricing modifier metadata required to admit a Messages request. Even applying the listed rates to the native full-window reservation would require $8.013 for the 650-token request, above the preregistered $0.52 per-verifier ceiling. Claude received no request. This issue supplies no measured cross-family gain. [Pinned SWE-rebench release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39)

## Replay

From this directory run `python3 -B score.py` for the recorded selection and release scores. Run `python3 -B -m unittest discover` for the integrity checks. The comparator also verifies SHA-256 digests of the full manual and program observations, including successful return values and error diagnostics. It normalizes process-specific object addresses in Ignite errors. Each row of `cases.csv` records a full-observation comparison against manual registration for one event, lifecycle and history combination. `released.csv` contains each released node's outcome on all three source variants. `protocol.md` records the original timing, admission and exposure rules.

To reproduce a grid, prepare an upstream checkout at the recorded base and a Python environment with the dependencies above. To obtain the candidate, apply the output of `python3 -B score.py --patch` to a second checkout at the same base. Check the module SHA-256 values in `run.json`. For an unmodified parent in `/path/to/base` and the writer's checkout in `/path/to/direct`, run:

```sh
python3 -B event_probe.py /path/to/base manual > manual.json
python3 -B event_probe.py /path/to/direct candidate > candidate.json
python3 -B score.py --compare registered direct manual.json candidate.json
```

For a calibration fault, run `event_probe.py` on the parent with `ignore_event`, `drop_filter`, `return_handle`, or `wrap_handler` in place of `manual` and compare with that variant. For the timing experiment, append `--before-removal` to both observation commands and use the `before_removal` phase in the comparator. To grade the release independently, apply the pinned row's `test_patch` to each checkout, use the row's solution patch for the reference only, and run the node IDs in `released.csv`.
