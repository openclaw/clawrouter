# Does a third frontier model expand SWE-bench coverage?

Claude Opus 4.6, GPT-5.2 high and GPT-5.2 Codex each attempted the same 500 SWE-bench Verified repairs once with mini-SWE-agent 2.0.0. The question for a third worker is how often it repairs an issue both incumbents missed, and whether a caller can recognize when to choose it. [Claude submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_claude-4-6-opus) · [GPT high submission](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260217_mini-v2.0.0_gpt-5-2-high) · [Codex submission and evaluation log location](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20260219_mini-v2.0.0_gpt-5-2-codex/metadata.yaml)

| Rule applied to the 500 issues | Solved |
| --- | ---: |
| Always Claude | 378 |
| Always GPT high | 364 |
| Always Codex | 364 |
| Perfect choice between Claude and GPT high | 407 |
| Perfect choice including Codex | 414 |
| Out-of-fold repository choice, two workers | 372 |
| Out-of-fold repository choice, three workers | 370 |

Codex solved seven of the 93 issues missed by both incumbents. The upper bound rose 1.4 percentage points. A caller would need a signal that picks those seven without losing more solved issues elsewhere. Every Codex patch existed and applied, so escalating a missing or unappliable Codex patch to Claude would have triggered zero times.

For the observable routing control, assign issues to five folds using the unsigned big-endian SHA-256 digest of their instance ID modulo five. Learn the strongest global worker on the other four folds. Switch to a repository's leader only if it leads that global worker by at least two training successes locally. Break ties in the order Claude, GPT high, Codex. With all three eligible, the rule chose Claude 404 times, GPT high 14 times and Codex 82 times. These are task-level quality comparisons with one recorded attempt per worker. Cost-matched additional runs and their variance remain unmeasured.

## Reproduce

Use the two pinned per-instance files from the [frontier pair replay](README.md). Run from this fixture directory.

```sh
python3 third_frontier.py opus-per_instance_details.json gpt-per_instance_details.json
```

The bundled CSV records four boolean fields from all 500 official Codex `report.json` files. Only the leading status fields were read during collection. The instance IDs match the incumbent submissions, and the 364 resolved statuses reproduce the submission's reported 72.8%. The CSV SHA-256 is `5d86d5e902e76fca3900bddd33e97874b65992a0703979d02b5475067cfa6930`. Pass `--reports /path/to/logs` to cross-check against a local mirror containing `<instance>/report.json` for each issue.
