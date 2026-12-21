# Do short entity descriptions help the resolver?

The test uses two passages for each of 41 fresh ambiguous names, disjoint from both earlier studies. We froze the source descriptions before model inference. For each of 265 candidate URIs, we requested the corresponding English Wikipedia title from Wikidata and required its returned sitelink to match. The snapshot contains 262 matched items, 257 English descriptions, and each matched item's QID and revision. Unmatched candidates stay in the choice list with an empty description. The English structured descriptions are available under CC0. [Wikidata licensing](https://www.wikidata.org/wiki/Wikidata:Licensing) · [Candidate snapshot](entity-card-snapshot.json)

The archive combines 80% semantic similarity and 20% popularity to supply the preferred ID. Development on a separate set had already selected that ranker and the Llama lead. Both models see the same mark and candidate evidence on second readings. The descriptions come from a later public snapshot than the original passage collection. This experiment tests resolution given a retrieved candidate set that includes the intended ID. [ShadowLink comparison](contextual-entity.md) · [SCODEL study of concept definitions](https://arxiv.org/abs/2610.27637)

```sh
python3 -B entity_cards_trial.py acquire DATA_DIR card-study.jsonl
python3 -B entity_cards_trial.py replay DATA_DIR card-study.jsonl --expect-sha256 JOURNAL_DIGEST
```
