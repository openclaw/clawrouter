# Can another model rescue an empty patch more often than the same model?

Nebius published five independently indexed trajectories per configuration on 111 May–June 2026 issues in five languages. We selected the July common `swelike` scaffold with Claude Opus 5 and GPT-5.6 Sol (medium). All 1,110 selected trajectories matched their archived evaluation and had a recorded wall time. The 111 issue IDs had no overlap with our previous 500-issue SWE-bench Verified study. [Nebius dataset and methodology](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/README.md) · [Earlier benchmark](../swe-verified-overlap/empty-patch.md)

We fixed the selection rules before inspecting patch status or grades. The primary comparison starts with Opus run 0. On a null or zero-byte patch, it takes run 1 from Opus or GPT. The sensitivity analysis rotates the starting index across all five draws, wrapping at five. It reuses the same 111 issues. Every selected trajectory ended in `submit` and contained a nonempty patch with a diff hunk. **There were zero triggers**. Both empty-patch policies tied standalone Opus at 70/111 in the primary comparison and 352/555 across rotations. This archive supplies no estimate of which provider is preferable after an actual empty submission.

We also tested using an independent peer as evidence to skip a third attempt. If the first two patches are byte-identical and nonempty, use the original Opus patch. Otherwise run Opus two indices after the primary. SHA-256 is over the actual UTF-8 patch bytes. The selector never uses the hidden grade. Both peer policies fall back to the same third draw.

| Slice | Peer | Exact-agreement early exits | Resolved | Always using third Opus | Perfect two-attempt selection ceiling |
| --- | --- | ---: | ---: | ---: | ---: |
| Run 0, 111 issues | Second Opus | 1 | 67 | 67 | 74 |
| Run 0, 111 issues | GPT | 1 | 67 | 67 | 83 |
| Five rotations, 555 issue-runs | Second Opus | 3 | 352 | 352 | 383 |
| Five rotations, 555 issue-runs | GPT | 4 | 352 | 352 | 413 |

The agreement decisions caused zero rescues and zero regressions against the third Opus. The two-attempt ceiling counts issues solved by either of the first two attempts. Realizing it would require choosing the successful patch whenever the attempts disagree. In the run-0 comparison, always keeping the primary resolved three more issues than either agreement policy.

Opus and GPT had different internal retry histories. The archive recorded positive inner retry numbers on 62/555 Opus and 291/555 GPT trajectories. Each policy receives the same number of independently indexed draws per stage. Equal tokens, dollars or internal provider requests are unverified. Every public `cost_usd` was null. The replay sums the recorded elapsed seconds for the selected canonical attempts in sequence. Those totals omit queueing, and the archive does not establish whether durations include earlier internal retries.

[Single-call language routing](language-routing.md) fits a pre-inference table and evaluates it on held-out repositories and an external benchmark.

[Live frontier judge with both patch orders](frontier-ballots.md)

[When to request a frontier peer after a worker runs tests](test-escalation.md)

## Reproduce

From this directory run `python3 replay.py` and `python3 -B -m unittest test_replay.py`. Both use the standard library and the checked-in scalar snapshot. The replay reports each baseline, the full count of selected attempts, exact elapsed-time sums, early exits and the hindsight ceilings. Issues missing a draw or a matching evaluation are excluded and listed. There were no exclusions for the pinned source.

To rebuild `runs.csv`, use Python 3.11+ with PyArrow and run `python3 collect.py /path/to/july-shards > rebuilt.csv`, then compare the files with `cmp runs.csv rebuilt.csv`. The collector verifies all nine source SHA-256 digests before projecting rows. It retains grade, run metadata, recorded usage and a patch fingerprint. No executable source or trajectory text is included. The data projection is adapted from **Nebius SWE-rebench Leaderboard Trajectories**, revision `ed7fa382d5a6bbdd1524a0fde184f76fc88982e8`, licensed under CC BY 4.0. [Pinned July shards](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/multilingual_2026_07) · [Source license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/LICENSE)

## How much can a second provider add?

Run `python3 -B pair_coverage.py` for the two-draft selection ceilings. Each of the 111 issues has five Opus and five Sol attempts. On each issue, enumerate all 25 mixed pairs and the 10 distinct pairs per single model. Average within each issue first, then weight issues equally. Reusing a draw in several pairs does not create new tasks.

| Choice | Expected issue solve rate |
| --- | ---: |
| One Opus / one Sol, individually | 63.42% / 62.34% |
| Two Opus, perfect selection | 68.83% |
| Two Sol, perfect selection | 71.26% |
| One of each, perfect selection | 74.77% |

Both mixed drafts passed on 50.99% of pairs, only Opus on 12.43%, only Sol on 11.35%, and neither on 25.23%. For a selector restricted to choosing an existing draft, expected accuracy equals the both-pass rate plus the grade-discordant rate times its accuracy on those disagreements. It takes 52.27% correct decisions on discordant pairs to tie standalone Opus, 75% to tie the two-Opus ceiling and 85.23% to tie the two-Sol ceiling. These thresholds apply to this draw distribution. A chooser cannot observe hidden grades online.

Dropping one repository at a time left the mixed ceiling 2.66–4.13 percentage points above the better single-model pair ceiling. This sensitivity range spans 65 omissions, with no claim that repositories or attempts are independent. Generation charges are missing and the two configurations had different internal retries. This replay measures candidate availability. Verifier accuracy, generation cost and any newly synthesized repairs need separate measurements.

[Can the public checks identify a better frontier repair?](probe-collisions.md)

[Replay frontier repairs through mypy and Chromium](../swe-rebench-consumers/README.md)

[When workers report passing tests on competing frontier patches](terminal-outcomes.md)

[Frontier revisions on generated Pydantic callers](../swe-rebench-discriminator/README.md)
