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
