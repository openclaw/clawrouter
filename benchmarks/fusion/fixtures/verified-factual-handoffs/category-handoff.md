# Category-grounded entity handoffs

The adaptive title-only Llama reader missed 37 of 192 links in the [previous experiment](choice-margin-replication.md). The right entity was on its menu for 15 of those misses and none of the observed readers chose it. This experiment adds independent information about the candidates' fields, places and activities.

Use all 66 passages for the 33 remaining paired ShadowLink names in the 13–80-candidate pool. A preceding retrieval-only comparison had established menu coverage. The readers' answers were unseen. Each name has one Top and one Shadow passage pointing to different entities. The unchanged adaptive reader receives eight candidates on 56 passages and twelve on ten. Keep all passages in the score, including the three whose correct entity is outside the menu.

## Evidence and controls

Look up the English Wikipedia article for each exact displayed title. Leave redirects, normalized-only matches and missing pages empty. From the article's nonhidden categories, keep up to three labels that share the most distinct words with the surrounding passage. Break ties by preferring categories unique to one candidate on that menu and then by the category name. Selection uses only the context and the candidates. The snapshot covers 397 of 406 distinct titles. Of 568 candidate slots, 556 have evidence, including all 63 on-menu targets.

A neutral title-only Qwen3-Coder-Next read triggers a second opinion whenever its label differs from the retrieval leader, including an invalid answer. Three challengers use the same reversed menu, instruction and object shape: Llama 3.3 70B with categories, Llama with blank category fields, and Qwen with categories. A second workflow gives Qwen the categories up front and invokes Llama on the same kind of dispute. Its blank-Llama comparison holds Qwen's actual decision fixed. Direct title-only Llama receives the original adaptive reader's exact request. Direct card and title readers differ in presentation and formatting. The comparison of populated versus blank Llama cards isolates the category content.

The original source filter allowed topical categories such as “... stubs.” They appeared on 61 cards in 36 passages. Source review identified this before scoring. The corrected study drops labels ending in “stub” or “stubs” before ranking categories. It reuses 258 identical request keys and acquires 72 changed answers. Both studies keep the original cohort, menu widths, model pins and category snapshot. The serving counts for each workflow charge only the readings it would dispatch. The acquisition populated all controls. Two zero-call baselines return the semantic/popularity leader or select the candidate with the most passage words unique to its displayed category labels, breaking ties in retrieval order.

## Measured outcomes

The first accuracy column retains topical stub labels. The remaining columns use the corrected cards. Top and Shadow each contain 33 passages. Dense reads use Llama. The local calls used the two preinstalled checkpoints and incurred zero API charges.

| Workflow | With stubs / 66 | Corrected / 66 | Top / 33 | Shadow / 33 | Dense reads | Total calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Retrieval leader | 29 | 29 | 21 | 8 | 0 | 0 | 0 |
| Category word overlap | 35 | 35 | 24 | 11 | 0 | 0 | 0 |
| Direct Qwen, titles | 44 | 44 | 24 | 20 | 0 | 66 | 16,230 |
| Direct Qwen, categories | 54 | 53 | 28 | 25 | 0 | 66 | 31,576 |
| Direct Llama, titles | 52 | 52 | 29 | 23 | 66 | 66 | 15,687 |
| Direct Llama, blank cards | 52 | 52 | 29 | 23 | 66 | 66 | 20,223 |
| Direct Llama, categories | 55 | 55 | 30 | 25 | 66 | 66 | 30,026 |
| Qwen titles → Llama blank | 52 | 52 | 29 | 23 | 39 | 105 | 28,722 |
| Qwen titles → Llama categories | 53 | 53 | 29 | 24 | 39 | 105 | 34,660 |
| Qwen titles → Qwen categories | 51 | 50 | 27 | 23 | 0 | 105 | 35,771 |
| Qwen categories → Llama blank | 51 | 51 | 29 | 22 | 35 | 101 | 42,197 |
| Qwen categories → Llama categories | 53 | 53 | 29 | 24 | 35 | 101 | 47,669 |
| Llama titles → Qwen categories | 54 | 54 | 29 | 25 | 66 | 104 | 33,614 |
| Llama titles → Llama categories | 55 | 55 | 31 | 24 | 104 | 104 | 32,859 |

The title-only Qwen gate escalated 39 passages. Giving Qwen category cards changed that count to 35. The existing Llama-first gate escalated 38. The three missing menu targets count against every reader.

The paired changes below use the corrected receipts. Each win corrects a mistake by the comparison workflow, and each loss spoils a correct link. The two-sided sign test uses ambiguous names as pairs.

| Candidate | Compared with | Wins | Losses | Name-level p |
| --- | --- | ---: | ---: | ---: |
| Qwen titles → Llama categories | Qwen titles → Llama blank | 2 | 1 | 1.000 |
| Qwen titles → Llama categories | Qwen titles → Qwen categories | 5 | 2 | 0.375 |
| Qwen titles → Llama categories | Direct Llama, categories | 0 | 2 | 0.500 |
| Qwen categories → Llama categories | Qwen categories → Llama blank | 3 | 1 | 0.625 |
| Qwen categories → Llama categories | Direct Llama, categories | 0 | 2 | 0.500 |
| Direct Llama, categories | Direct Llama, blank cards | 4 | 1 | 0.375 |
| Llama titles → Qwen categories | Llama titles → Llama categories | 2 | 3 | 1.000 |

The prespecified opt-in criterion required improvement over the same gate with blank Llama cards, at least 55/66 correct to match the strongest direct Llama, and fewer than 66 dense reads. Neither new gate met all three conditions. The existing resolver strategies remain available.

The original campaign made 330 distinct requests. The corrected campaign added 72 and reused 258. This study records logical serving costs and actual native receipts; acquiring the full matrix in model groups does not measure end-to-end serving latency.

[Original observations](category-handoff-results.json) · [Corrected observations and token counts by model](category-handoff-no-stubs-results.json)

## Matched Qwen follow-up

The original Qwen category view scored 54/66 versus 44/66 on neutral titles, but the two prompts differ in formatting and instructions. After seeing that comparison, we added a Qwen prompt with identical card objects, order and instructions, leaving all category fields blank. On the corrected cards Qwen scored **53/66 versus 48/66 blank**. It recovered eight blank-card misses and spoiled three correct links (six names won, two lost, paired name sign p=0.289). Qwen needed 31,576 tokens with categories and 20,559 with blank cards. Its two invalid category outputs count as misses. Direct category Llama scored 55/66 with 30,026 tokens. Both category readers missed eight of the same passages. No timing comparison was run.

The matched control required 66 new Qwen reads. The two source journals supplied all 330 corrected reader views. Through the existing batch resolver, direct Llama titles, direct Llama cards, the Llama-first same-family card reread and the Llama-first Qwen card reread reproduced all their respective decisions and token counts. [Matched Qwen receipts and per-model accounting](category-handoff-qwen-blank-results.json)

## Did wrong choices favor popular entities?

The [192-passage retrospective](choice-margin-replication.md#which-wrong-entities-did-the-direct-reader-choose) found 16 higher archived in-link scores among 22 covered, valid Llama errors. On these separate 66 passages, three direct misses had no correct entity on the menu. Of the eleven remaining title-reader errors, five chose a higher in-link score than gold, against 3.18 expected from a uniformly chosen wrong option on each menu. For direct category Llama, four of eight covered errors chose a higher score, against 1.47 expected. The two readers missed different sets of passages. These counts describe their choices and do not identify why the readers made them.

## Reproduce

The benchmark uses the pinned ShadowLink source files described in [the entity-linking benchmark](contextual-entity.md), the included category snapshot and the same two local model pins as the earlier experiments. Run from this fixture directory.

```sh
python3 -B category_handoff.py acquire SOURCE_CACHE original.jsonl
python3 -B category_handoff.py acquire SOURCE_CACHE corrected.jsonl --without-stubs original.jsonl --original-sha256 "$(cat original.jsonl.sha256)"
```

The corrected trial verifies the original journal checksum and its exact request inventory before reuse. The supplement records that digest in a sibling .original.sha256 file before its first read and verifies it on every resume and replay. Omit the original checksum option to select the published experiment's original journal.

The [frozen category memberships](entity-category-snapshot.json) come from English Wikipedia contributors via the [MediaWiki categories API](https://www.mediawiki.org/wiki/API:Categories). Each matched record gives the page ID and observed revision ID. Look up a revision using `https://en.wikipedia.org/w/index.php?oldid=REVISION`. Memberships were observed on December 21, 2026. They can change independently of the page revision and may contain knowledge added after the ShadowLink passages were collected. The byte checksum binds the actual values used here. The snapshot is attributed separately from the benchmark code under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). To collect a new snapshot into an unused path, run `python3 -B category_evidence.py SOURCE_CACHE fresh-snapshot.json`. A new snapshot is a new experiment.

Replay the published measurements with both receipts, their seals and the original binding in place.

```sh
python3 -B category_handoff.py replay SOURCE_CACHE original.jsonl --expect-sha256 b05e42d8e811061b23c45faa037612f9a6262c9f2dd26240bfdca20d888f40c0
python3 -B category_handoff.py replay SOURCE_CACHE corrected.jsonl --without-stubs original.jsonl --expect-sha256 63e50c9dad6fd4ff9b715e16f497f40d5e47be0730c0dcf0d041a8af193c9813
```

For the matched Qwen follow-up, supply the two source journals and a separate blank-control journal. The control binds their checksums before dispatch. Point `--source-pins ORIGINAL_SHA256 CORRECTED_SHA256` at the digests of an independent replication to use its sources.

```sh
python3 -B category_blank_qwen.py acquire SOURCE_CACHE original.jsonl corrected.jsonl blank-qwen.jsonl
python3 -B category_blank_qwen.py replay SOURCE_CACHE original.jsonl corrected.jsonl blank-qwen.jsonl --expect-sha256 98e628f7f61ffe9d2555264b80d6a9ba35e036b4f7dbd6468c6810e53411c6ff
```

## Direct card-reader batch times

Both arms use the same 66 corrected card packets in packet order. Each of six consecutive batches runs once on each reader using the normal CLI and fresh receipts. Each reader starts three batches in the prespecified QL/LQ/LQ/QL/QL/LQ sequence. Timings include CLI startup, local model access and receipt journaling. The caller has already prepared the category descriptions. The measurements used one Apple M5 Max with 128 GiB unified memory, the pinned local models and no forced model eviction or warm-up. Host load was uncontrolled. Each trial records checkpoint residency.

| Batch / order | Qwen seconds | Llama seconds | Qwen correct | Llama correct |
| --- | ---: | ---: | ---: | ---: |
| 1 / Qwen first | 4.80 | 40.21 | 9 | 9 |
| 2 / Llama first | 19.77 | 28.18 | 7 | 9 |
| 3 / Llama first | 21.52 | 57.44 | 9 | 9 |
| 4 / Qwen first | 10.54 | 101.15 | 8 | 7 |
| 5 / Qwen first | 24.37 | 81.76 | 10 | 10 |
| 6 / Llama first | 20.02 | 72.84 | 10 | 11 |

Across six batches of eleven passages, Qwen completed 66 card reads in 101.02 seconds and Llama in 381.59. Qwen finished first in all six batches. Qwen linked 53/66 correctly and Llama linked 55/66. Both readers reproduced every archived decision. Across the 66 calls, Ollama reported 38.81 seconds of prompt evaluation for Qwen and 270.40 for Llama. It reported 53.09 seconds of model loading for Qwen and 43.39 for Llama.

Run from the fixture directory with the two original quality journals and the pinned source cache. Acquiring fresh timings requires an empty directory. Replaying the published measurements uses the original campaign directory and checksum.

```sh
python3 -B category_serving.py acquire SOURCE_CACHE new-timing-directory
python3 -B category_serving.py replay SOURCE_CACHE published-timing-directory --expect-sha256 eadd06c3a3cf98ec193e09a913e5f765a26d6ac9ab806bd09611f61dab539ba0
```

[Sealed wall times, residency and native token counts](category-serving-results.json)

[A masked context reader](masked-context.md) tests whether passage evidence can corroborate a link when the second reader cannot see the candidate titles.
