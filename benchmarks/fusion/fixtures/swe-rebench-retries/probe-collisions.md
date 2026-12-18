# Can the public checks identify a better frontier repair?

The public checks returned identical pass flags for both repairs in every pair where their official grades differed. This rules out using those flags alone to distinguish the two repairs on those pairs. A selector with access to other evidence could still distinguish them.

| Five rotated pairs per issue | Pairs | Identical check vectors | Challenger-only solves | Indistinguishable challenger-only solves | Primary-only solves with identical checks |
| --- | ---: | ---: | ---: | ---: | ---: |
| Opus 5 and GPT-5.6 Sol | 30 | 29 | 4 | 4 | 4 |
| Opus 5 and an Opus 5 retry | 30 | 28 | 5 | 5 | 5 |

The six issues cover SQLFluff identifier quoting, templating and PostgreSQL placeholders, and tox interpreter names, config substitution and schema validation. Five attempts per model on each issue give 60 trajectories. Each Opus draw is paired with the next draw modulo five. The draws repeat the same six issues. On the templating issue all ten repairs passed all five public checks, yet only four passed the archived benchmark. A pass count also loses information when two patches satisfy different checks.

Run `python3 probe_collisions.py` from this directory for the aggregate and per-issue counts. Run `python3 -m unittest test_probe_collisions` to check the replay. It reads recorded observations and makes zero model calls.

The snapshot records one bit per named check in the order listed for each issue. The observations came from executing the frozen candidates twice against the same local public checks. The task parent and reference repair qualified the checks before joining candidate grades. Each row identifies the canonical trajectory and SHA-256 of its patch. The resolved flag comes from the selected archived evaluation. The fixture replays these observations, so the comparison measures the information in the recorded flags. It does not establish which behavior a passing patch will preserve in production. The benchmark observations adapt Nebius SWE-rebench under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Pinned trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8) · [Pinned task release](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39)
