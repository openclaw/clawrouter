# Keeping bilingual examples intact for the Fusion adviser

The translation caller budgets approved example text. The Worker separately bounds the adviser's message history before adding its adviser instructions. A large example pool can fill the caller's budget and then lose the translation direction, glossary instructions or the source side of a bilingual example during adviser preparation.

We built requests for all 53 public WMT26 finance reports using the same 15 approved bilingual report pairs and source-relevant ordering. We projected each resulting message array through the shared Worker function `boundedAdviserHistory` at 24,000 UTF-16 units. We counted a complete example only if the exact original user-source and assistant-target strings survived as adjacent messages. [Source pool and comparison](RELEVANCE.md)

| Caller setting | Client pairs | Complete adviser pairs | Complete original conversations after projection | Annotated term occurrences available in complete adviser pairs |
| --- | ---: | ---: | ---: | ---: |
| 80,000 example characters | 237 | 56 | 0/53 | 3,395/6,930 |
| Fixed 20,000 example characters | 53 | 53 | 53/53 | 3,909/6,930 |
| 80,000 example characters and adviser limit 24,000 | 65 | 65 | 53/53 | 3,970/6,930 |

All three settings retained the final source text on every report. With the 80,000-character example budget alone, none retained the complete original translation instruction. Specifying the adviser limit gained 575 reference-annotated occurrences available within complete adviser pairs. The final model also receives the smaller client history: its example coverage decreases from 5,060 to 3,970. This option is useful when both legs need the same evidence. The benchmark measures context delivered, with no model generation or translation-quality score.

```sh
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/adviser-context.py /path/to/cache --fetch
```

Use Python 3.10 or later with `sacrebleu==2.5.1` and Node 24 or later with native TypeScript support. The fixture verifies pinned input files and checks the actual message content and order. A Worker integration test exercises adviser construction, single-system preparation and the final aggregator on an exact-budget synthetic request.

## Hold final-model context fixed

For each report we built the same 80,000-character example history and varied only the adviser projection at 24,000 UTF-16 units. One arm took the newest pairs that fit. The other ranked only the final panel's example sources against the current source using the translation caller's TF-IDF function. Selection had no access to reference terms. All three final inputs contained the original 237 pairs across 53 documents and covered 5,060 of 6,930 annotated term occurrences.

| Adviser input | Instructions intact | Complete pairs | Annotated occurrences in complete pairs | Adviser content units across 53 reports |
| --- | ---: | ---: | ---: | ---: |
| Default recent message truncation | 0/53 | 56 | 3,395 | 1,272,000 |
| Newest complete pairs | 53/53 | 57 | 3,395 | 946,878 |
| Source-ranked complete pairs | 53/53 | 63 | 4,087 | 1,054,494 |

Ranking increased complete-pair coverage on 29 reports, tied on 10 and reduced it on 14. The mean paired difference was +11.26 percentage points (95% document bootstrap interval +6.62 to +16.44). Newest complete pairs tied the default on all 53. All three kept the source intact. Adviser units count message content before the persona and provider formatting. This comparison cannot establish whether the additional terms improve the final translation. The Worker integration test compares the dispatched adviser and final request bodies with the solo final body using simulated upstream responses.
