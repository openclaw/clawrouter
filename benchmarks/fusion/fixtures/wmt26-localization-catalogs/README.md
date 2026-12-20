# Assemble a localization catalog by its application keys

Gemma 4 31B and GPT OSS 120B supplied complementary translations for one of 72 WMT26 software catalogs. Neither response contained every usable field. Combining the two produced **8 complete catalogs**, compared with **7** for selecting whichever whole response passed. The same rule adds nothing over fixed GPT 5.5, which completes all 72. These are offline replays of original document-level model calls. [WMT26 requests and submissions](https://github.com/wmt-conference/wmt26-general-mt/tree/63aa5d24311a7e7e3e8173528f3771c7e8b4be78)

| First → peer | First | Peer | Either whole worker | Fused | Fused with fields from both | Second calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT OSS 120B → GPT 5.5 | 7 | 72 | 72 | 72 | 4 | 65 |
| GPT 5.5 → Gemini 3.1 Pro | 72 | 72 | 72 | 72 | 0 | 0 |
| Gemma 4 4B → GPT 5.5 | 0 | 72 | 72 | 72 | 29 | 72 |
| Gemma 4 31B → GPT OSS 120B | 0 | 7 | 7 | 8 | 6 | 72 |
| Mistral Medium 3.5 → DeepSeek V4 Pro with reasoning | 18 | 68 | 69 | 69 | 4 | 54 |
| Command A+ with reasoning → GPT OSS 120B | 67 | 7 | 67 | 67 | 0 | 5 |

A worker gets the same deterministic cleanup as the pair. Rows count complete catalogs after projection to required keys. Intact-input counts agreed on this subset. A passing output contains exactly the source keys, with a nonblank string and the required multiset of literal `{{name}}` variables at each key. Every accepted field was checked against its originating worker and rendered with independently bound values. The source-copy control also passes 72/72. Both the fusion gain and the 64 failures in the 31B/120B experiment concern application structure.

The one joint-only win was a 28-field Thai catalog. Gemma supplied 19 usable fields; GPT OSS 120B supplied 27, including nine Gemma lacked. Replaying the reverse order as a sensitivity delivered the same eight catalogs on the identical 72 requests, preserving all 27 GPT fields and borrowing just one Gemma field on the Thai example. Starting with 120B needed 65 second calls instead of 72. Neither order established translation quality on the rescued field.

The organizers' original English software requests cover 133 documents. Four distinct flat source maps repeated across 19 targets qualify (76 documents). The primary table excludes the four Egyptian Arabic catalogs inspected while designing the parser. The Japanese and Korean directions absent in the earlier segment study contribute eight catalogs; per-key fusion adds zero completions over whole-response selection there. The scorer reports all three slices plus the full set. These cases reuse the same four English sources.

An exploratory complete-prefix parser and a per-line variant recovered additional fields but neither completed another primary catalog on any pair. Both did rescue one catalog on the Egyptian Arabic inspection slice for Command A+ and GPT OSS 120B. The shipped helper uses strict JSON. The two exploratory controls stay in the benchmark.

## Translation quality and cost

Of the fields on successfully delivered primary catalogs, 36 different GPT 5.5/Gemini values could be matched to both workers on a common human evaluation screen. The first worker averaged 59.72/100, the peer 74.17. The structural policy kept GPT on all 36. On the 31B/120B pair the corresponding means were 42.96 and 48.70 across 27 matched fields, all selected from the first. No field supplied by a peer on a reconstructed primary catalog had a matched human grade. A translation can preserve all variables while missing the meaning. [Human evaluation data](https://huggingface.co/datasets/wmt/wmt26-mteval-data/tree/99e33155f88540c0c2855b810e42d5f3eab63fe7)

A second request is charged logically even if it fails. The 31B/120B pair requires 144 original document calls versus 72 for a fixed worker. These pre-existing submissions measure neither serving latency nor new inference cost. Only GPT 5.5/Gemini supplied comparable token triples on both sides across the primary cohort. The scorer reports input, output and thinking tokens separately, restricted to records with all six values. The archived peer received the original document. A peer prompted with only missing keys would be a different experiment.

## Does the published ensemble deliver usable catalogs?

Wayfinder, GPT 5.5 and Gemini 3.1 Pro all supplied 72/72 intact primary catalogs. Restricting to different translations of the same original key on the same human rating screen, Wayfinder averaged 84.25 versus GPT's 87.26 across 53 fields in four catalogs from two source families (15 wins, 18 ties, 20 losses). Against Gemini the means were 77.53 versus 76.56 on 154 fields in eight catalogs from three source families (45 wins, 54 ties, 55 losses). These small, different subsets measure field preference within usable outputs. They do not supply a full-document fluency grade. [Wayfinder paper](https://aclanthology.org/2026.wmt-main.78/) · [Recorded results](external.json)

Rebuild this separate comparison with `python3 external.py /path/to/wmt26-general-mt /path/to/wmt26-grand.parquet`. It verifies the original submissions, reuses the same key-level structural and rendering checks, then joins field grades only when both full original catalogs passed.

## Use and reproduce

```js
import { selectLocalizationCatalog } from './scripts/fusion-localization-catalog.mjs';

const result = await selectLocalizationCatalog(source, firstTranslation, fetchPeer);
if (result.valid === true) publishCatalog(result.text);
```

The callback receives unresolved original key names and runs at most once. An empty initial string requests all required keys. A complete first or replacement can retain its original JSON fence. Reconstructed responses are flat, unfenced JSON. An unsupported source returns the first text with `valid: null`. If both candidates leave a required key unresolved, the function returns the first text with `valid: false`. Callback failures propagate. The same helper runs offline with `node scripts/fusion-localization-catalog.mjs input.json`, where the input contains `source`, `first` and `peer` strings.

Run `python3 score.py` and `python3 -m unittest test_score` here. From the repository root run `node --test test/fusion-localization-catalog.test.mjs`. The text-free fixture contains 456 ordered pair observations. To rebuild, supply the original files listed in [sources.json](sources.json) under their release-relative paths, the [pinned grand Parquet](https://huggingface.co/datasets/wmt/wmt26-mteval-data/blob/99e33155f88540c0c2855b810e42d5f3eab63fe7/wmt26-grand.parquet), and an existing output directory. Use Node, Python 3.12, PyArrow 26.0.1 and Jinja2 3.1.6.

```sh
python3 build.py /path/to/wmt26-general-mt /path/to/wmt26-grand.parquet /path/to/output
```

The builder verifies source sizes and Git blob identities plus the Parquet SHA-256. It runs the shipped JavaScript callback on original submissions, checks both fixed workers with an independent parser and rejoins exact same-screen field grades. The archived study used column ranges at the immutable Parquet revision. The [study protocol](protocol.md) records the staged hypotheses and exclusions.

[Translate product strings with a glossary](../../../../docs/fusion-product-terminology.md) measures whether the translated value uses the product’s approved term.
