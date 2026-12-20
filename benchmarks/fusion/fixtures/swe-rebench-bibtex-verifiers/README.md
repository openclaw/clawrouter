# Can a verifier change a frontier repair?

A localized GPT-6.3 Astra patch fixed the reported BibTeX title and passed the writer's public gate. It still parsed `@article{X}` inside a comment as a real article. A verifier chose that input before it saw any released tests. Giving the same writer the document and the actual and expected block sequences led it to fix three further released targets. A neutral second look left all three failing. The fixed three-document suite also found the triggering input. [Original issue](https://github.com/sciunto-org/python-bibtexparser/issues/515) · [Cohort](../swe-rebench-frontier-escalation/cohort.json) · [Released dataset](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39)

| Pinned program | Released targets / 6 | Preservation / 21 | Protocol documents / 30 |
| --- | ---: | ---: | ---: |
| Parent | 0 | 21 | 14 |
| Direct Astra | 3 | 21 | 22 |
| Astra with a neutral second look | 3 | 21 | 22 |
| Astra with the executed counterexample | 6 | 21 | 26 |
| Upstream reference | 6 | 21 | 22 |

One draw per revision on the fifth fixed repository. Both revisions used the same public issue, original source spans, first patch, 1,600-token cap and low reasoning effort. They both edited the original source. The feedback arm additionally received one actual discrepancy. Its four additional document passes include the exposed case and three other inline contexts. The four remaining failures involve indented continuation lines beginning with an entry-shaped literal. The broad document oracle counts balanced literals as text. The upstream reference also fails those four cases and four additional continuation cases. Treat these as exploratory observations about ambiguity between literal text and recovery after malformed input. The 27 released tests ran on native macOS with Python 3.12.16 and the actual pinned parser.

## What the extra model contributed

Two separate Astra calls chose the same three cases. DeepSeek V4 Pro reached its enforced 650-token cap, returned no usable case list and incurred $0.003340. The mixed verifier pair therefore has no complete coverage score. The two-call same-family path cost $0.009136 and the attempted mixed path cost $0.007908, sharing the first call. Individual request times were 2.15 s for shared Astra, 8.09 s for DeepSeek and 1.97 s for the second Astra. The direct writer, neutral revision and evidence revision cost $0.031044, $0.035584 and $0.042524. All six calls together cost $0.121628 in catalog tariffs. Usage entries were reconciled separately.

A human localized source and specified the document grammar and expected outputs. Verifiers only chose case IDs. The initial revision hypothesis was registered after the first patch, before full document outcomes or verifier selections. The earliest verifier-selected failing inline entry-shaped literal triggered both revisions. All model choices and patches were sealed before opening the released tests or upstream reference. This experiment measures how executed evidence affected this repair; additional issues are required to estimate solve rate. There is no production routing change.

## Replay

Run `python3 -B replay.py` and `python3 -B -m unittest discover` here. `released.csv` holds the released test IDs and per-program outcomes. `observations.json` holds the observed parsed values for the protocol documents. Replay recomputes the oracle verdicts and verifies a digest of the complete observed block sequences for each program.

For a fresh run, use the base commit and dataset revision recorded in `run.json` and install the pinned parser's dependencies. To recreate a model program, apply the output of `python3 -B replay.py --patch grounded` (or `direct` or `neutral`) to that base. Use the released row's patch for the upstream reference. Compare the SHA-256 of `bibtexparser/splitter.py` to the corresponding source identity. Run `python3 -B bib_probe.py /path/to/checkout | python3 -B replay.py --verify grounded` to compare the actual program's structured outputs. Apply the dataset row's separate test patch and run the listed pytest nodes to check the released outcomes.

The [two-turn Qwen experiment](two-turn/README.md) compares diagnosis and editing from the original parser and the direct Astra draft, including checks against the repository's 794 existing splitter tests.
