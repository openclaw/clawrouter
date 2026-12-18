# Exact patch agreement before a third attempt

On the same 239 held-out issues, the November Opus 4.5 and GPT-5.1 Codex submissions produced 34 byte-identical, nonempty patches. Choose the older GPT patch on an exact match and run February Opus 4.6 everywhere else. We fixed the rule before inspecting the matches. All 478 older patch objects were listed. Of the other 205 pairs, 14 contained an empty patch and 191 did not meet the matching rule. No pair failed verification.

| Strategy | Issues resolved | Newer Opus attempts | Historical USD |
| --- | ---: | ---: | ---: |
| November GPT solo | 160 | 0 | 144.11 |
| November Opus solo | 176 | 0 | 176.85 |
| February Opus solo | 181 | 239 | 135.64 |
| Accept the older GPT patch on agreement, otherwise run February Opus | 183 | 205 | 446.46 |

Of the 34 accepted patches, 32 solved the issue. The two identical but unsuccessful patches also failed under newer Opus. Agreement rescued two issues and regressed zero relative to newer Opus across the evaluation set. The older two submissions' resolution labels matched on every accepted pair. Two rescues on one historical split provide little evidence about how this will transfer.

Generating the older pair cost $320.96. If those attempts already exist, the remaining third attempts cost $125.50, saving $10.14 compared with running newer Opus on all 239. From scratch the policy cost $446.46, compared with $456.60 to generate all three and $135.64 for newer Opus solo. These are replayed submission charges. The experiment incurred no model charges.

The offline replay uses the checked-in patch fingerprints and the three corresponding submission summaries linked in the [submission replay](README.md).

```sh
python3 agreement.py opus.json gpt.json opus-feb.json
```

Add `--collect` to print a fresh fingerprint snapshot from the public submission logs. For each held-out issue, the collector checks the two submitted `patch.diff` listings. It reads both objects only when their positive sizes and ETags match. It compares the actual bytes and records the SHA-256 for confirmed matches. Missing or empty patches abstain. Changed or missing objects during a conditional read also abstain. The replay reads no test output or grading logs to select a patch. Different ETags can cause an abstention even for identical bytes. Different encodings of an equivalent edit can also miss an early exit. The harness writes the submitted model patch before applying it. [Harness source](https://github.com/SWE-bench/SWE-bench/blob/02e7a74ffd0b707aab73d203fe87bdc7c76afc8e/swebench/harness/run_evaluation.py#L288-L293) · [Opus submission](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20251124_mini-v1.16.0_claude-opus-4-5-20251101/metadata.yaml) · [GPT submission](https://github.com/SWE-bench/experiments/blob/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20251124_mini-v1.16.0_gpt-5.1-codex/metadata.yaml)
