# Which reviewer should go first?

A policy that requires **both** reviewers to favor the challenger by at least ten points returns the same answer in either reviewer order for fixed ratings. The first reviewer determines which expensive operations can be skipped. On 1,014 held-out items, putting Terra first saved **49 translations and 20 individual review scores** relative to Sol first. All 81 switches and all 933 decisions to keep the incumbent were identical item by item.

| First reviewer | When the second reviewer scores the incumbent | Translations | Sol ratings | Terra ratings | Total ratings |
| --- | --- | ---: | ---: | ---: | ---: |
| Sol | After primary margin win | 1,353 | 1,353 | 214 | 1,567 |
| Terra | After primary margin win | 1,304 | 243 | 1,304 | 1,547 |
| Sol | Before generating the challenger | 1,253 | 1,253 | 439 | 1,692 |
| Terra | Before generating the challenger | 1,253 | 400 | 1,253 | 1,653 |

Pass the preferred first reviewer as `judge` and the other as `confirm` to the [example caller](bounded_review.py). Set `precheck_confirmation=True` to consult both before buying the challenger when the first review leaves the margin reachable. Each reviewer still scores each candidate at most once. This assumes the same candidate texts, bounded scores and margin in both orders. A live service may return different draws or have different latency. Under Terra first, moving confirmation earlier avoided 51 translations and 51 Terra scores, and added 157 Sol scores. If the two scores cost the same, early confirmation wins on spend when one challenger translation costs more than 106/51 (about 2.08) scores. The replay counts potential calls and supplies no billing or latency measurements. [Held-out cohort and frozen two-reviewer rule](bounded-review.md)

## Can the reviewers find a better answer?

A separate comparison fixes the incumbent to Gemini 3.1 Pro and the peer to GPT 5.5. Of the 704 jointly human-reviewed WMT26 text segments, **214** had both exact displayed targets, compatible displayed source text and both independent published reviewer score series. They cover 29 documents in seven directions. A further 440 media items were excluded before joining and 490 text items lacked a candidate or rating in the pinned files. The 214-item subset and the 1,014-item replay use the same release and can overlap. This comparison uses human grades from a shared review screen. [Full candidate cohort](number-checks.md)

| Gemini-first selection | Mean cESA | Major-error flags | Human-score wins / losses vs Gemini | Challenger translations | Sol / Terra scores |
| --- | ---: | ---: | --- | ---: | --- |
| Keep Gemini | 82.255 | 32 | 0 / 0 | 0 | 0 / 0 |
| Always use GPT (fixed comparison) | 80.362 | 32 | 60 / 66 | — | 0 / 0 |
| Source-number gate, require an exact source sequence | 82.255 | 32 | 0 / 0 | 16 | 0 / 0 |
| Require Sol margin ≥10 | 82.652 | 31 | 4 / 1 | 214 | 428 / 0 |
| Also require Terra margin ≥10 | 82.442 | 31 | 1 / 0 | 214 | 428 / 10 |
| Require both margins only inside the number gate | 82.255 | 32 | 0 / 0 | 16 | 32 / 0 |
| Ask for GPT when incumbent Sol <80, require both margins | 82.442 | 31 | 1 / 0 | 7 | 221 / 2 |

The score-based oracle could select 60 better GPT answers, reaching 86.460. Only three were inside the source-number gate. The single-reviewer gain of +0.397 had a document-resampled interval of −0.088 to +1.101. The doubly confirmed gain of +0.187 came from one item. These observations support measuring how often the trigger reaches a real opportunity before spending on reviewers. On these 214 items, standard Sol first needed 245 translations and 251 scores. Early Terra-first confirmation needed 227 translations and 258 scores. These are the two cheapest alternatives across the four exact schedules when the reviewer scores cost the same. Early Terra first wins when a challenger translation costs more than 7/18 of a review score. Every choice matched. The tested sub-80 heuristic has no such equivalence guarantee on new items.

Use the same pinned annotations, builder and judge Parquet layout as the [existing replay](bounded-review.md). The numeric checks never receive human labels; the oracle arms are diagnostics. Python needs NumPy for the organizer's builder and PyArrow for the pinned review files.

```sh
python3 review_signal.py /path/to/annotations.json /path/to/07-build_synthetic_references.py /path/to/judge-release
python3 replay_bounded_review.py /path/to/annotations.json /path/to/07-build_synthetic_references.py /path/to/judge-release --terra-first --precheck-confirmation
python3 -m unittest test_bounded_review test_review_signal
```
