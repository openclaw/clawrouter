# Django formatting and duration repair

How often can a second model recover a bad first patch? We selected all eight matches among 231 Django issues in SWE-bench Verified using the case-insensitive title pattern `parse_duration|numberformat|dateformat\.|floatformat|timesince\(|formats\.get_format`. Selection used the public issue text and base revision. Each model supplied an existing mini-SWE-agent 2.0.0 patch per issue. All eight patches from each model applied.

| Policy | Resolved | Acquisitions | Historical model cost |
| --- | ---: | ---: | ---: |
| GPT-5 mini | 7/8 | 8 | $0.194224 |
| Claude Opus 4.6 | 7/8 | 8 | $2.118314 |
| GPT-5.2 high | 7/8 | 8 | $1.671932 |
| Mini then Opus, public probes | 7/8 | 8 | $0.194224 |
| Mini then Opus, require original suite | 6/8 | 9 | $0.938367 |
| Mini then Opus, properties and contract-adjusted suite | 7/8 | 8 | $0.194224 |

The other prespecified primary cascade was Opus → GPT-5.2 high. The secondary comparison was Mini → GPT-5.2 high.

| Cascade | Public, properties or combined gates | Original-suite gate |
| --- | --- | --- |
| Opus → GPT-5.2 high | 7/8, 8 attempts, $2.118314 | 6/8, 9 attempts, $2.439833 |
| Mini → GPT-5.2 high | 7/8, 8 attempts, $0.194224 | 6/8, 9 attempts, $0.515743 |

All three models failed the same duration issue, so perfect selection among these patches also scores 7/8. Each passed 42 public target examples, 16 preservation examples and 20,485 generated inputs. The original parents passed three target examples and all 16 preservation examples. The 19,998 year-format inputs dominate the property count.

The original suites run 111 test methods across the eight revisions. All three candidates for the small-decimal issue fail one old assertion expecting scientific notation. The public issue requests a fixed decimal zero in that exact case. The adjusted gate changes that single expected value in a disposable copy of the parent tests and still runs every method. Unconditionally preserving the old answer rejects a correct patch. For durations the generated examples assume signed components, exactly the assumption shared by the reporter and the three model patches. Passing more examples under that assumption leaves the semantic disagreement unresolved.

We froze the public probes on the parents. After observing the public and original-suite behavior we specified the properties and stale-assertion treatment. We froze the routes before joining the published per-instance grades. This narrow, single-project sample and the original submissions' recorded costs describe a retrospective replay.

## Reproduce

Run in a disposable offline environment. Prepare the following immutable inputs in one directory. Reuse existing files. The replay verifies archive and patch digests in `inputs.json`.

* Save `https://codeload.github.com/django/django/tar.gz/<base>` as `<instance>.tar.gz`.
* Save each `https://swe-bench-submissions.s3.amazonaws.com/bash-only/<submission>/logs/<instance>/patch.diff` as `<instance>.<model>.diff`. The submission names for `mini`, `opus`, and `gpt` are respectively `20260217_mini-v2.0.0_gpt-5-mini`, `20260217_mini-v2.0.0_claude-4-6-opus`, and `20260217_mini-v2.0.0_gpt-5-2-high`.
* Use Python 3.12+ for the replay driver, Python 3.9 for seven Django revisions and Python 3.11 for 16485. Make asgiref 3.8.1, pytz 2025.2, sqlparse 0.5.3 and typing_extensions 4.12.2 available to the latter two interpreters. Node and Git are required. The replay writes temporary extracted files and never contacts a model.

From this directory run

```sh
python3.12 replay.py "$INPUTS" --python39 python3.9 --python311 python3.11 > observations.json
node route.mjs "$INPUTS" observations.json mini opus combined > predictions.jsonl 2> selections.json
```

The router uses the repository's native cascade. It emits one SWE-bench prediction per issue, including an empty patch on abstention. Gate names are `public`, `suite` (public plus unmodified parent tests), `properties` (public plus generated cases), and `combined` (all three with the corrected decimal expectation). The prediction format supports standard SWE-bench grading. To score a trace, use each submission’s `per_instance_details.json` from [SWE-bench/experiments at the study revision](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified). Each of the three submission directories named above contains that file. Save them as `mini.json`, `opus.json` and `gpt.json`, then run

```sh
python3.12 score.py selections.json --mini mini.json --opus opus.json --gpt gpt.json
```

The scorer checks the three digests, counts a solve only for the selected patch, and charges each attempted model’s archived cost, including both attempts on abstention. It also reports each solo baseline and the best possible selection among the donors.

## A larger model on the shared duration failure

We followed up on the known shared failure after seeing the published issue-level grades. Before opening the official test patch or reference repair, we wrote six executable interpretations and froze two prompts. GPT-6.3 Astra chose from the same menu in both calls. The direct arm received the issue summary and choices. The assisted arm also received observed donor behavior and the old test expectation. Both selected `UA`. The archived prompts, choices, pre-grading patch digests and measured results are in [duration-study.json](duration-study.json).

| Clock rule | ISO sign on clock only | ISO sign on days and clock |
| --- | ---: | ---: |
| C, sign each component | 11/12 | 11/12 |
| U, one sign governs the clock, reject inner signs | 12/12 | 12/12 |
| H, try the whole-clock rule then allow signed components | 11/12 | 11/12 |

These counts use all 2 designated failure-to-pass and 10 preservation methods with the official test patch applied. The pristine parent and each archived model patch scored 11/12. The reference scored 12/12. The official tests specifically reverse two older expectations and reject a signed inner component. They distinguish the clock rules but do not distinguish the two ISO policies. The human-defined menu also contains a deterministic winner. This was a targeted rescue of a known miss, with equal direct and assisted scores. Neither a prospective eight-issue improvement nor a benefit attributable to model collaboration was measured.

Reproduce the chosen prediction from the same pinned archive with `python3.12 duration.py "$INPUTS" UA > duration.jsonl`, then evaluate the prediction on `django__django-10999` with the standard SWE-bench Verified harness. Substitute any other policy from the table to reproduce its control. The two live selections together cost $0.005488 at the campaign tariff.
