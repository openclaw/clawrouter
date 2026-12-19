# Check interpolation before requesting another translation

GPT OSS 120B preserved verbatim placeholders in 148 of 155 eligible WMT26 software **segments**. Requesting GPT 5.5 on the seven failures preserved them in 155/155. A separate Jinja2 renderer confirmed that the seven replacement strings inserted the expected values. GPT 5.5 alone also passed 155/155.

**The original request was a JSON document.** WMT created these segments from whole-document submissions. Six of the seven switches came from documents where the initial submission already contained the expected aggregate placeholder counts. Splicing the segments can duplicate a value. Use this operation on a string whose identity the application already knows, such as the value of one localization key. Check a multi-key response against its source keys before considering individual values. No changed pair received a joint human rating. [Original WMT requests and submissions](https://github.com/wmt-conference/wmt26-general-mt/tree/63aa5d24311a7e7e3e8173528f3771c7e8b4be78)

| First → peer | Paired eligible | First passes | Peer passes | Checked result | Second calls | Runtime passes, first → selected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT OSS 120B → GPT 5.5 | 155 | 148 | 155 | 155 | 7 | 148 → 155 |
| GPT 5.5 → Gemini 3.1 Pro | 160 | 160 | 160 | 160 | 0 | 160 → 160 |
| Gemma 4 4B → GPT 5.5 | 160 | 148 | 160 | 160 | 12 | 150 → 160 |

The 120B route would make 162 logical calls on 155 eligible inputs, versus 155 for the fixed frontier. Of 1,767 official English software segments, the primary pair supplied two nonblank outputs on 1,592. A uniformly random trigger making the same seven extra calls across the eligible subset projects 148.32 structural passes. Always obtaining both costs 310 calls on that subset. Renaming existing simple slots on the first answer alone fixed zero cases. The archive does not measure the price or latency of serving isolated strings.

The 160 eligible segments cover 13 distinct English strings from four underlying documents and 17 targets. All 14 human-rated frontier pairs kept the first answer; two items had a joint rating for the 120B/5.5 pair. On those respective subsets, the mean peer-minus-first scores were +14.64 and +20.00 on the 0–100 scale. These are descriptive fixed-worker comparisons. None measures a substitution. [WMT ratings and provenance](https://huggingface.co/datasets/wmt/wmt26-mteval-data/tree/99e33155f88540c0c2855b810e42d5f3eab63fe7)

## Use the offline check

```js
import { selectPlaceholderTranslation } from './scripts/fusion-placeholder-fallback.mjs';

const picked = await selectPlaceholderTranslation(sourceString, firstTranslation, fetchPeer);
return picked.text;
```

The callback is lazy. A supported source has one or more ASCII identifiers inside exact double braces. The comparison preserves name, case and multiplicity and allows reordering. Other brace syntax in a source makes the check abstain. Additional braces in a candidate fail the literal contract. Jinja2 accepted two Gemma translations that this exact contract rejected. Callers whose application permits additional syntax should use its native validator. A peer with an invalid or empty reply leaves the original text in place. Callback errors propagate. A successful selection only certifies this placeholder check. The CLI accepts a JSON object with `source`, `first` and `peer` via `node scripts/fusion-placeholder-fallback.mjs select -`.

## Reproduce

Run `python3 -m unittest test_score` and `python3 score.py` here. The fixture contains hashes, decisions, rendering verdicts and same-screen numeric scores. To rebuild from the [pinned organisers’ file](https://huggingface.co/datasets/wmt/wmt26-mteval-data/blob/99e33155f88540c0c2855b810e42d5f3eab63fe7/wmt26-grand.parquet), use Python 3.12, PyArrow 26.0.1, Jinja2 3.1.6 and Node. Run `python3 build.py /path/to/wmt26-grand.parquet /existing/output` and compare both files. The builder runs the shipped selector on real translations, including callback accounting. Only literal text and plain variable expressions enter the independent renderer. The study used column-range reads at the pinned revision and cross-checked every eligible row against a second implementation; the full-file digest is verified when rebuilding locally. The [protocol](protocol.md) records the original single-brace rule, which had zero eligible items, and the source-only correction made before scoring.
