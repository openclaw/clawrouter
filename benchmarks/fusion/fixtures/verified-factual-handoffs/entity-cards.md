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

## Matched empty descriptions

For the unconditional Llama reader, real and empty descriptions both produced **62/82** correct links. Supplying the descriptions fixed three and broke three. Tokens increased from 21,778 to 25,520. On the 23 escalations, each family fixed two and broke one relative to its own empty-description control. Both full-description policies finished at 63/82 versus 62/82 for their empty controls. This ablation used another 105 local calls and 28,216 tokens. [Matched results](entity-blank-card-results.json)

## Transfer of the ranked policy

The first 64-passage test motivated two fresh comparisons. Their 192 and 82 passages share zero names, candidate URIs or normalized passages with each other or the first test. The same Llama lead, semantic/popularity ranker, option ordering and decision rule apply in both fresh cohorts. [First held-out test](contextual-entity.md) · [192-passage replication](selective-entity.md)

| Ranked-proposal comparison | First 64 | Fresh 192 | Fresh 82 | Fresh total / 274 | Fresh calls | Fresh tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Archive alone | 44 | 113 | 56 | 169 | 0 | 0 |
| Direct Llama | 49 | 144 | 63 | 207 | 274 | 60,999 |
| Llama with a Llama reread | 52 | 147 | 62 | 209 | 366 | 81,249 |
| Llama with Qwen review | 53 | 141 | 65 | 206 | 366 | 81,425 |

The mixed-family route won 15 passages and lost 16 against direct Llama on the fresh cohorts. Against a matched Llama reread it won five and lost eight. The cross-minus-same difference was −1.09 accuracy points, with a descriptive 95% name-cluster bootstrap interval of −3.65 to +1.46 points. The interval uses 10,000 resamples of whole name pairs within each cohort (seed 71). The first 64 are excluded from this estimate. All three studies and the matched description control used 1,298 new local calls and 302,946 tokens.

For workflows that must always select an ID, the direct reader gives comparable accuracy here at lower token cost. For workflows that can defer, agreement and answer coverage have a different trade-off. These panels contain two contrasting uses per name and require the intended entity among the retrieved candidates. [Run the resolver](resolve-entity.md)
