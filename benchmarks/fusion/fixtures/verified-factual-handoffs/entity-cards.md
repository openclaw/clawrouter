# Do short entity descriptions help the resolver?

The test uses two passages for each of 41 fresh ambiguous names, disjoint from both earlier studies. We froze the source descriptions before model inference. For each of 265 candidate URIs, we requested the corresponding English Wikipedia title from Wikidata and required its returned sitelink to match. The snapshot contains 262 matched items, 257 English descriptions, and each matched item's QID and revision. Unmatched candidates stay in the choice list with an empty description. The English structured descriptions are available under CC0. [Wikidata licensing](https://www.wikidata.org/wiki/Wikidata:Licensing) · [Candidate snapshot](entity-card-snapshot.json)

The archive combines 80% semantic similarity and 20% popularity to supply the preferred ID. Development on a separate set had already selected that ranker and the Llama lead. Both models see the same mark and candidate evidence on second readings. The descriptions come from a later public snapshot than the original passage collection. This experiment tests resolution given a retrieved candidate set that includes the intended ID. [ShadowLink comparison](contextual-entity.md) · [SCODEL study of concept definitions](https://arxiv.org/abs/2610.27637)

```sh
python3 -B entity_cards_trial.py acquire DATA_DIR card-study.jsonl
python3 -B entity_cards_trial.py replay DATA_DIR card-study.jsonl --expect-sha256 JOURNAL_DIGEST
```

## Fresh 82-passage comparison

| Route | Correct / 82 | Common / 41 | Overshadowed / 41 | Calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Archive | 56 | 36 | 20 | 0 | 0 |
| Llama titles | 63 | 34 | 29 | 82 | 17,558 |
| Llama descriptions, one read | 62 | 36 | 26 | 82 | 25,520 |
| Gated Llama titles, second answer decides | 62 | 36 | 26 | 105 | 22,618 |
| Gated Qwen titles, second answer decides | 64 | 38 | 26 | 105 | 22,701 |
| Gated Llama descriptions | 63 | 36 | 27 | 105 | 24,975 |
| Gated Qwen descriptions | 63 | 37 | 26 | 105 | 25,189 |
| Gated Llama titles, archive ranks proposals | 62 | 36 | 26 | 105 | 22,618 |
| Gated Qwen titles, archive ranks proposals | 65 | 38 | 27 | 105 | 22,701 |

The lead agreed with the archive on 59 passages, correctly on 48. It disagreed on 23 passages and was correct on 15 of them. The two description-assisted routes each ended with 15 correct in this latter group. The strongest route here used the two title-only proposals and the independent ranking. It corrected seven and lost five against direct Llama. Against the matched reread it corrected five and lost two. Both first and second readings returned valid labels throughout. Acquiring the primary comparisons used 233 local calls and 60,912 tokens. [Full metrics and paired counts](entity-card-results.json)

The one-reader description route reverses the options relative to the title-only lead. The gated comparison holds the second reader and reversal fixed, but represents candidates as objects when supplying descriptions. The separate empty-description control keeps the reader, reversal, candidate labels, object fields and escalation decisions fixed. It changes only the values of the description fields and reuses the sealed lead and full-description receipts.

```sh
python3 -B blank_entity_cards.py acquire DATA_DIR card-study.jsonl empty-cards.jsonl --primary-sha256 CARD_DIGEST
python3 -B blank_entity_cards.py replay DATA_DIR card-study.jsonl empty-cards.jsonl --primary-sha256 CARD_DIGEST --expect-sha256 EMPTY_DIGEST
```
