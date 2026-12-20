# History transfer and a percentage-triggered handoff

The WMT26 finance release has 53 Traditional Chinese source reports with English references. All eight published workflow outputs are present and nonempty for each report. The organizer supplies one intact paragraph per report and a null delimiter. None contains one of the 15 complete original seed reports or an organizer segment flagged as seen. Six reports contain shorter aligned source examples used by the authors. The [aligned-evidence comparison](FINANCE-EVIDENCE.md) repeats the analysis without those six. We kept all 53 as independent document units. Scores are document-average chrF2 with 2,500 paired document bootstrap draws. [Organizer release](https://github.com/wmt-conference/wmt26-terminology) · [CUNI-ÚFAL system](https://aclanthology.org/2026.wmt-main.120/) · [Amazon TARL system](https://aclanthology.org/2026.wmt-main.119/)

| Released workflow | Unguided | With bilingual examples | Paired difference (95% interval) |
| --- | ---: | ---: | ---: |
| GPT-5.6 Sol history | 77.933 | 79.206 | +1.273 [+0.879, +1.681] |
| GPT-5.6 Sol hybrid | 77.933 | 79.006 | +1.073 [+0.672, +1.497] |
| GPT-5.6 Sol extracted dictionary | 77.933 | 77.680 | −0.254 [−0.496, +0.028] |
| Claude Opus 4.8 TARL | 76.042 | 75.771 | −0.271 [−0.533, −0.031] |

The three GPT workflows have identical unguided predictions. The history workflow beat unguided GPT on 44 reports and lost on nine. It beat the sample-conditioned Claude workflow on all 53. A selector limited to these two finished reports cannot improve on fixed GPT history on this metric. Cash cost, latency, semantic adequacy and human preferences are unmeasured.

## Can a printed percentage trigger useful cooperation?

The selector compares the multiset of explicitly printed signed decimal percentages in the source and translation. It accepts English “percent” and “per cent”, canonicalizes Unicode width and trailing decimal zeros, and abstains on ambiguous numeric formats. It asks for the peer only if the incumbent has a parseable mismatch. It takes the peer only when the peer matches the entire source multiset. The rule sees no evaluation translations before the choice. Each request for a peer costs an additional original workflow output.

Of 53 sources, 32 had an eligible percentage, seven had an ambiguous expression and 14 had no printed percentage. Starting from GPT, the check requested Claude on five documents and replaced none. Unconditionally taking Claude on those five lost on every switch, reducing overall chrF2 by 0.368. Starting from Claude, the check requested GPT on 13 and switched on five, increasing overall chrF2 from 75.771 to 76.286 (+0.515, interval +0.095 to +1.007). On all five switches, GPT's percentage multiset matched the reference and Claude's differed. Fixed GPT history scored 79.206. Matching numeric literals alone does not verify what each number refers to.

## Request construction and limits

The 15 public bilingual example reports contain 264,503 source-plus-target Unicode characters. The caller's ordered 80,000-character budget fits four whole pairs, using 78,766 characters. The published CUNI finance workflow realigned whole documents into sentence pairs and selected relevant pairs before translation. These are different inputs. The archived scores measure the entrants' workflows. The English release provides annotated target strings and has no separate inflected-target field, so the history replay's inflection counter has no denominator here.

```sh
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/history.py /path/to/cache --pair zhen --fetch
python benchmarks/fusion/fixtures/wmt26-terminology-handoff/percentages.py /path/to/cache
```

Use Node 22 or later and Python 3.10 or later with `sacrebleu==2.5.1`. Both commands reuse the pinned public release files, including identical baseline blobs. The percentage-decision SHA-256 is `c8bbd58e58c18bec11ce89addb1481f506c6a46845cfb32c430bc4e2723ce030`.
