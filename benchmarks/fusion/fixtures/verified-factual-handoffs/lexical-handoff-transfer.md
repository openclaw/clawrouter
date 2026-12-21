# Check the retrieval menu before choosing a reader

A retriever can omit the correct entity from both readers’ shortlist. If either lexical ranker favors an entity in positions 9–12, the new route sends all twelve titles directly to Llama. Otherwise it uses neutral Qwen on eight titles, with Llama deciding disagreements with the top-ranked candidate. The rule was fixed before scoring and uses only caller-supplied rankings.

| Panel | Passages | Widened | Llama eight | Fixed Qwen handoff | Llama lexical width | Lexical handoff |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 96 | 20 | 74 | 74 | 78 | 78 |
| First confirmation | 48 | 5 | 37 | 37 | 38 | 38 |
| Second confirmation | 48 | 7 | 40 | 37 | 41 | 38 |
| Combined confirmation | 96 | 12 | 77 | 74 | 79 | 76 |

| Combined confirmation usage | Qwen reads | Llama reads | Total reads | Tokens |
| --- | ---: | ---: | ---: | ---: |
| Llama eight | 0 | 96 | 96 | 21,282 |
| Fixed Qwen handoff | 96 | 42 | 138 | 30,833 |
| Llama lexical width | 0 | 96 | 96 | 21,854 |
| Lexical handoff | 84 | 50 | 134 | 30,452 |

Against fixed Qwen-first handoff, the new route corrected 2 links and lost 0 across the 96 confirmation passages (paired name-level sign test p=0.500).
Against single-reader lexical-width Llama, the new route corrected 2 links and lost 5 across the 96 confirmation passages (paired name-level sign test p=0.453).

Both narrow readers missed on 16 passages. They agreed on the same incorrect link on 8. The new route corrected 2 of the shared misses. Paired names are the independent grouping unit; the first confirmation cohort was previously studied for another purpose.

The development panel used archived native requests throughout. The two confirmation panels required 10 additional twelve-title Llama readings in total. Every other reading was reused by exact request key from a source-pinned journal. On the serving panel, the direct arm supplied Llama and the per-packet arm supplied Qwen. Usage counts the logical work each policy would request. Times in the JSON are sums of historical per-request observations, not measurements of running the new policy end to end.

## Reproduce

From this directory, use the native source cache for the earlier width, critique, quorum and serving crossovers. The runner validates source hashes, cohort separation, expected requests and the permitted supplementary menu before acquiring. Replay reads only sealed journals.

```sh
python3 -B lexical_handoff_transfer.py replay /path/to/source-cache /path/to/lexical-handoff-transfer-v1.jsonl --expect-sha256 c79847a0ddfcfefe940012244820900b476d0c20e38a8e83091713ba6a16f8c4
```

[Resolver input and CLI](resolve-entity.md) · [Complete counts and paired comparisons](lexical-handoff-transfer-results.json)
