# Deciding which entity links to return

Two large models can agree on the wrong meaning of a name. This study tests whether their agreement at least helps a search assistant identify which links to defer. It uses 96 previously unused ShadowLink names, with two independently presented passages for each name. The 192 passages have a median of seven candidate entities. Each arm proposes the same lead answer. Only the decision to return it varies. [Cross-model uncertainty study](https://arxiv.org/abs/2604.17112) · [Initial reader comparison](contextual-entity.md)

The lead and archive ranker come from the first study's development split. The support-only arm orders valid lead answers by where the independent archive ranked the chosen candidate. The two confirmation arms first consider whether a second reading agrees, then use the same archive support and the same passage-hash tie break. The second reading reverses and relabels the choices. One arm uses the lead family again; the other uses the peer family.

The primary offline comparison lets each policy reserve exactly 144 of 192 answer slots. The policies can choose different passages. Secondary cuts reserve 50%, 90% (rounded down) and 100%. The primary 95% percentile interval uses 2,000 resamples of entire name pairs and recomputes both cutoffs. A separate per-request rule returns a valid answer whenever the two readings agree. This latter rule can run independently on each incoming question and has variable coverage. None of the arms generates a clarifying question.

All per-policy usage includes the lead on every passage and the second read on every valid lead where the policy requires agreement. The report distinguishes malformed replies, wrong links, and correct links withheld. The same receipts are shared across measurements. [Models and local replay](synthesis.md)

```sh
python3 -B selective_entity.py acquire DATA_DIR entity.jsonl selective.jsonl --calibration-sha256 CALIBRATION_DIGEST
python3 -B selective_entity.py replay DATA_DIR entity.jsonl selective.jsonl --calibration-sha256 CALIBRATION_DIGEST --expect-sha256 SELECTIVE_DIGEST
```

## Held-out results

| Answer slots | Archive support alone | Same-family confirmation | Cross-family confirmation |
| --- | ---: | ---: | ---: |
| 96 of 192 | 81 correct | 86 correct | 92 correct |
| 144 of 192 (primary) | 117 correct | 124 correct | 124 correct |
| 172 of 192 | 135 correct | 141 correct | 139 correct |
| All 192 | 144 correct | 144 correct | 144 correct |

At the fixed 75% answer rate both second readers left 20 wrong links. Compared with the same-model reread, cross-family confirmation gained on nine names, lost on nine and tied on 78. The paired name-cluster 95% interval for the difference in precision was −5.56 to +4.17 percentage points. At the secondary 50% cutoff, cross-family confirmation left four wrong links versus ten for the same-family reader. That advantage varied with the chosen cutoff.

The per-query agreement rule returned 120 correct and 11 wrong links out of 131 accepted with the peer. The same-model rule returned 134 correct and 21 wrong out of 155 accepted. These policies differ in both precision and coverage. The peer withheld 24 correct answers, compared with ten withheld by the same-family rule. The two-reader confidence policies used 384 calls each, costing 87,965 tokens with the peer and 86,876 with the same family. The lead plus archive support used 192 calls and 43,441 tokens. [Full results](selective-entity-results.json)

### Independent replication of ranked proposals

After the earlier 64-passage result and before inspecting the fresh cohort, we registered a secondary transfer endpoint for the previously frozen ranked-proposal policy. It uses the same readers and candidate ranking and reuses these receipts. The independent archive scored 113/192, direct Llama 144/192, Llama with a reversed Llama reread 147/192 and Llama with a reversed Qwen reading 141/192. Both gated policies escalated 69 passages (261 calls). The cross-family route gained eight and lost eleven against direct Llama. Against the matched reread it gained zero and lost six, across six different names.

Of the 51 cross-family errors, 18 came from a wrong answer shared by the lead and archive before escalation. On 17, neither second-stage proposal was correct. On 16, the archive ranked the correct proposal below the other one. The new acquisition used 576 local calls and 131,400 tokens. The held-out panel deliberately balances common and overshadowed meanings and conditions on retrieval of the gold candidate. Traffic-level accuracy and clarification costs require separate measurement.
