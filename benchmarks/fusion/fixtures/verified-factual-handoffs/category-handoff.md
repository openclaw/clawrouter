# Category-grounded entity handoffs

The adaptive title-only Llama reader missed 37 of 192 links in the [previous experiment](choice-margin-replication.md). The right entity was on its menu for 15 of those misses and none of the observed readers chose it. This experiment adds independent information about the candidates' fields, places and activities.

Use all 66 passages for the 33 remaining paired ShadowLink names in the 13–80-candidate pool. A preceding retrieval-only comparison had established menu coverage. The readers' answers were unseen. Each name has one Top and one Shadow passage pointing to different entities. The unchanged adaptive reader receives eight candidates on 56 passages and twelve on ten. Keep all passages in the score, including the three whose correct entity is outside the menu.

## Evidence and controls

Look up the English Wikipedia article for each exact displayed title. Leave redirects, normalized-only matches and missing pages empty. From the article's nonhidden categories, keep up to three labels that share the most distinct words with the surrounding passage. Break ties by preferring categories unique to one candidate on that menu and then by the category name. Selection uses only the context and the candidates. The snapshot covers 397 of 406 distinct titles. Of 568 candidate slots, 556 have evidence, including all 63 on-menu targets.

A neutral title-only Qwen3-Coder-Next read triggers a second opinion whenever its label differs from the retrieval leader, including an invalid answer. Three challengers use the same reversed menu, instruction and object shape: Llama 3.3 70B with categories, Llama with blank category fields, and Qwen with categories. A second workflow gives Qwen the categories up front and invokes Llama on the same kind of dispute. Its blank-Llama comparison holds Qwen's actual decision fixed. Direct title-only Llama receives the original adaptive reader's exact request. Direct card and title readers differ in presentation and formatting. The comparison of populated versus blank Llama cards isolates the category content.

The original source filter allowed topical categories such as “... stubs.” They appeared on 61 cards in 36 passages. Source review identified this before scoring. The corrected study drops labels ending in “stub” or “stubs” before ranking categories. It reuses 258 identical request keys and acquires 72 changed answers. Both studies keep the original cohort, menu widths, model pins and category snapshot. The serving counts for each workflow charge only the readings it would dispatch. The acquisition populated all controls. Two zero-call baselines return the semantic/popularity leader or select the candidate with the most passage words unique to its displayed category labels, breaking ties in retrieval order.

## Reproduce

The benchmark uses the pinned ShadowLink source files described in [the entity-linking benchmark](contextual-entity.md), the included category snapshot and the same two local model pins as the earlier experiments. Run from this fixture directory.

```sh
python3 -B category_handoff.py acquire SOURCE_CACHE original.jsonl
python3 -B category_handoff.py acquire SOURCE_CACHE corrected.jsonl --without-stubs original.jsonl --original-sha256 "$(cat original.jsonl.sha256)"
```

The corrected trial verifies the original journal checksum and its exact request inventory before reuse. The supplement records that digest in a sibling .original.sha256 file before its first read and verifies it on every resume and replay. Omit the original checksum option to select the published experiment's original journal.

The [frozen category memberships](entity-category-snapshot.json) come from English Wikipedia contributors via the [MediaWiki categories API](https://www.mediawiki.org/wiki/API:Categories). Each matched record gives the page ID and observed revision ID. Look up a revision using `https://en.wikipedia.org/w/index.php?oldid=REVISION`. Memberships were observed on December 21, 2026. They can change independently of the page revision and may contain knowledge added after the ShadowLink passages were collected. The byte checksum binds the actual values used here. The snapshot is attributed separately from the benchmark code under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). To collect a new snapshot into an unused path, run `python3 -B category_evidence.py SOURCE_CACHE fresh-snapshot.json`. A new snapshot is a new experiment.
