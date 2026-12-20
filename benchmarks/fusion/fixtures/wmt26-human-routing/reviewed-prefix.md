# Pick a translation system after reviewing the opening

On 2,338 later segments, a router using human scores for two opening translations averaged **82.27** on the organizers’ 0–100 human quality scale. Choosing by language direction alone averaged **81.76**. The paired difference was **+0.51** points (95% source-document bootstrap interval −0.33 to +1.45). The strongest fixed system, Gemini 3.1 Pro, scored **80.85**. The trial supports keeping direction routing as the default for these model versions. A customer who already reviews a sample can try the opening policy.

The policy retrieves the two systems with the highest expected quality for this direction on development documents. The editor scores each opening translation from 0 to 100. Add each opening score to its development expectation and choose the higher sum for the rest of the document. Ties preserve the development ranking. The caller can request the pair first. It returns a system label and makes no model request.

```sh
python3 prefix_choice.py eng_Latn---deu_Latn
python3 prefix_choice.py eng_Latn---deu_Latn --scores '{"GPT 5.5":55,"Gemini 3.1 Pro":85}'
```

The example selects Gemini. An unseen direction uses global development estimates. System labels refer to the WMT submissions. A serving integration must map them to provider model IDs.

## What early feedback predicts

We froze the decision rule before comparing opening ratings with later scores. The original evaluation had already reported aggregate results on this human corpus. Development used 1,921 fully rated segments. Held-out evaluation required all four systems rated at index zero and on at least one later segment. The test contains 337 document–direction pairs, representing 107 source documents and 23 directions. Every decision uses only the opening, and quality excludes that opening for every method. The outcome measures the quality of later archived translations. The original systems each translated the **whole document** in a request. The archive measures neither live streaming nor the spend or latency of generating just a sample. [Organizer descriptions](https://github.com/wmt-conference/wmt26-general-mt/blob/63aa5d24311a7e7e3e8173528f3771c7e8b4be78/wmt26_participants.jsonl)

| Policy | Later human score ↑ | Mean major spans ↓ | Groups switched vs direction |
| --- | ---: | ---: | ---: |
| Gemini 3.1 Pro | 80.85 | .337 | 35 |
| GPT 5.5 | 78.78 | .322 | 302 |
| DeepSeek V4 Pro with reasoning | 73.19 | .528 | 337 |
| GPT OSS 120B | 56.85 | 1.067 | 337 |
| Direction alone | 81.76 | .280 | 0 |
| Switch if the incumbent opening has a major span | 81.29 | .307 | 76 |
| Review two openings | 82.27 | .263 | 89 |
| Review all four openings | 82.37 | .266 | 124 |
| Use two opening ratings from a different document in the same direction | 81.05 | .284 | 89 |

The primary policy removed a major-error flag on 56 segments and introduced one on 36. Comparing it with the same-direction rotated-opening control gave +1.22 points (95% interval +0.24 to +2.14). Comparing it with fixed Gemini gave +1.42 (+0.32 to +2.78). Each interval resamples the 107 source documents together across all their directions. Extra choices and secondary intervals are descriptive.

The primary choice takes 674 opening scores from 337 pairs. Those scores average **811 historical human assessments**. If an application generates by segment, the protocol would consume 3,012 candidate-segments including the opening, versus 2,675 for direction alone. These are workload units. The release contains no historical API bill for this policy. All 2,338 later segments lost complete two-system coverage when we excluded editors who had rated either opening candidate. The follow-up below selects just one opening editor to preserve independent later ratings.

## Can an independent model review the opening?

We tested the same two-candidate rule on the release’s source-based GPT-5.6 Sol medium and Terra judgments. The score joins require the same original candidate string displayed to the human and a common source across all four systems. We used only opening model judgments and retained every human-rated suffix in a qualifying group. The two usable judges cover 106 groups, 74 source documents, eight directions and 706 later segments. Both require 212 candidate scores. The archived xHigh run emits a constant placeholder. [Pinned evaluation release and caveats](https://huggingface.co/datasets/wmt/wmt26-mteval-data/blob/99e33155f88540c0c2855b810e42d5f3eab63fe7/README.md)

| Opening policy on the same 706 suffixes | Human score ↑ | Mean major spans ↓ | 95% interval for score gain vs direction |
| --- | ---: | ---: | --- |
| Direction | 82.13 | .226 | — |
| Strongest fixed, Gemini | 82.39 | .212 | −0.13 to +0.80 |
| Human | 82.45 | .226 | −1.64 to +2.57 |
| Sol medium | 82.18 | .227 | −1.48 to +1.59 |
| Terra | 82.24 | .225 | −1.44 to +1.73 |

The automated opening scores provided no clear gain. The earlier direction result and these opening rules can be reproduced separately. Use the pinned human archive and upstream builder in the [release replay instructions](README.md#reproduce-the-human-evaluation). The optional judge replay also needs PyArrow and the ten files in `opening-judge-sources.json` under their original `data/baselines` and `data/pairs` directories. The reader verifies their content digests before use.

```sh
python3 reviewed_prefix.py annotations.json 07-build_synthetic_references.py --independent-editors
python3 reviewed_prefix.py annotations.json 07-build_synthetic_references.py --judge-inputs /path/to/wmt26-mteval-data
python3 -m unittest discover
```

## A separate GPT and Claude comparison

WMT24 provides professional human error annotations for GPT-4 and Claude 3.5 in English→German, English→Spanish and Japanese→Chinese. We evaluated the two actual submissions with a binary opening signal: did a reviewer mark at least one major or critical target error? A language-direction prior fitted on 633 development pairs and the opening flag each get equal weight. The selected system supplies the later translations in that document. Source issues are excluded. The outcome here is the number of segments with a major/critical target error; no conversion to the WMT26 quality scale is needed. [Pinned Google MQM files](https://github.com/google/wmt-mqm-human-evaluation/tree/29acd6999aaea3586378c9dcb58d8cc4820cede3/generalMT2024)

| Policy | Later segments flagged / 737 ↓ | Major/critical target errors ↓ |
| --- | ---: | ---: |
| Fixed GPT-4 | 43 | 55 |
| Fixed Claude 3.5 | 50 | 74 |
| Language direction | 41 | 65 |
| Review both opening translations | 38 | 50 |
| Rotate opening ratings within language direction | 41 | 65 |

The 92 eligible document–direction groups cover 68 source-document identifiers. Reviewing 184 opening translations changed three document choices and removed five later flags while introducing two. The entire net reduction came from one English→German document. The 95% paired source-document interval for the reduction versus direction was **0.00 to 1.30 percentage points**. Each submitted system/segment has one recorded editor. Requiring different editors from both opening reviewers leaves zero complete later pairs. This second archive also cannot establish transfer to a different editor. Rater aliases are compared only within direction and document.

The 68 named identifiers correspond to 62 parent works after collapsing explicitly numbered literary chunks. The original identifier split puts chunks of six literary works on both sides. A sensitivity analysis drops all 88 suffixes from those works and keeps the fitted decisions fixed. The opening policy flags 34/649 versus 37/649 for the direction route. The replay also reports an interval clustered by parent work on this restricted sample.

Download the three original `mqm_generalMT2024_*.tsv` files from the pinned source and use Python's standard library from this directory. The replay verifies all three original Git blobs before reading annotations.

```sh
python3 mqm_openings.py /path/to/generalMT2024
```

## Does the opening choice transfer to another editor?

The primary replay picks one editor who saw the two proposed translations together on the opening screen. On later segments, it uses only scores from other editors who saw both candidates together. Unlike the four-system study above, each included segment only needs the two proposed systems. The two-system opening and a subsequent pair existed in 622 document–direction groups. Of those, 122 had a joint opening screen and 500 had only separate opening screens. Only 7 and 14 groups, respectively, had later segments graded independently. Every independently graded joint-screen group came from a document with multiple eligible opening reviewers.

| Opening condition | Independently graded segments | Groups switched / independently graded groups | Direction score | Reviewed score | 95% paired interval for difference | Major spans, direction → reviewed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Same screen | 16 | 2 / 7 | 91.88 | 91.25 | −2.14 to 0.00 | .188 → .188 |
| Separate screens only | 128 | 6 / 14 | 84.10 | 85.04 | −5.59 to +9.36 | .508 → .547 |

Across all joint openings the review changed 29/122 choices, and across separate openings it changed 161/500. On the independently graded segments only GPT 5.5 and Gemini 3.1 Pro supplied selected translations. The joint-screen choice changed 5/16 segments. Scored by the opening editor on those same 16 segments, the two routes averaged 79.38 and 70.63. For the 128 separate-screen segments, the respective opening editors gave 81.29 and 87.27. Restricting to four-system coverage at the opening and later segment leaves 12 and 84 independently graded segments. The 95% intervals resample source documents and are descriptive given the seven and fourteen documents. These samples establish neither a reliable independent-review gain nor performance on unreviewed documents.

One hindsight check distinguishes information lost in the opening from information lost by committing to one model for an entire document. On the 16 primary segments, choosing the best candidate per document with access to all later independent scores could have gained 1.88 points over direction. Choosing separately per segment could have gained 3.44. Neither value is a serving result.

Reproduce with the two pinned release files used above:

```sh
python3 split_editors.py annotations.json 07-build_synthetic_references.py
```

We select the smallest SHA-256 of the compact UTF-8 JSON array `["wmt26-opening-editor-v1", direction, document, editor]`, preserving non-ASCII characters. For separate screens, insert the candidate name before the editor and exclude both opening editors from all later independent grades. Repeated ratings are averaged within each person before taking an equal-weight mean over people for that candidate. The replay fingerprints choices before scoring the later segments. The organizer's reliability filter applies to the full release and each generator saw the whole source document. The reported scores measure archived translations under those conditions.
