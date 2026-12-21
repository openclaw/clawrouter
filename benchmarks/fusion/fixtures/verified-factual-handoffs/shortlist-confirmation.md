# Choosing when to call the heavier reader

A search service retrieves a shortlist and can either link a marked mention or defer it. This comparison measures which cases justify a call to Llama 3.3 70.6B after Qwen3-Coder-Next, an 80B mixture-of-experts model with about 3B parameters active per token. Each arm sees identical model ballots for each passage. [Qwen model card](https://huggingface.co/Qwen/Qwen3-Coder-Next)

We tested two reasons to skip the next call. The first uses a retrieval-margin threshold fitted on the earlier 192-passage calibration panel. Qwen must select the highest-ranked ID, and its retrieval score must exceed the runner-up by at least the fitted margin. Among the observed margins, select the one saving the most Llama calls with zero additional wrong links against full two-reader agreement on calibration. On a valid Qwen answer below the acceptance condition, ask Llama and require agreement. An invalid Qwen answer defers. This empirical rule has no distribution-free guarantee on a shifted panel. [Value-of-information routing](https://arxiv.org/abs/2612.21516) · [Risk control for cascades](https://arxiv.org/abs/2611.11114)

The second uses the retrieval winner as one ballot alongside Llama and Qwen. Return an ID if at least two agree, otherwise defer. The first model's agreement with retrieval settles the decision immediately. Each policy uses the same Llama forward reading and Qwen reversed reading. Swapping call order therefore changes cost while preserving the three ballots and their decision. The comparison holds family and presentation together.

## Retrieval and scoring

The pinned ShadowLink and VES releases have 155 eligible name pairs with 13–30 common candidates after excluding all earlier candidate URIs and normalized passages. Take the first 48 pairs in the original salted hash order. Rank each passage separately by the frozen semantic/popularity score, retain its first eight IDs and present them in deterministic hash order. The original full candidate sets contain the intended entities. The top-eight truncation can remove them. Keep every passage in every denominator, including those retrieval misses. The two senses of each name are processed separately. [Source join and archive](contextual-entity.md)

The input files are the same pinned Top, Shadow and VES files as the earlier study. Use the sealed calibration journal with digest `febacba727924ffd6e8e0bfd9999fb16caf8672d0093013221b4bd41d3684f8c`. The separate acquisition obtains both readings for all 96 passages, and replay charges each policy only for the receipts it consumes. Token totals include input and output. Recorded durations come from serial local acquisition grouped by family and do not estimate user-facing latency.

```sh
python3 -B shortlist_confirmation.py acquire DATA_DIR selective-entity-v1.jsonl shortlist.jsonl
python3 -B shortlist_confirmation.py replay DATA_DIR selective-entity-v1.jsonl shortlist.jsonl --expect-sha256 JOURNAL_DIGEST
```

## Results on 96 new passages

| Route | Correct links | Wrong links | Deferred | Llama calls | Qwen calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Archive | 53 | 43 | 0 | 0 | 0 | 0 |
| Direct Qwen | 68 | 27 | 1 | 0 | 96 | 21,142 |
| Direct Llama | 77 | 19 | 0 | 96 | 0 | 21,101 |
| Qwen and archive agree | 48 | 9 | 39 | 0 | 96 | 21,142 |
| Llama and archive agree | 51 | 5 | 40 | 96 | 0 | 21,101 |
| Both models agree, Llama first | 64 | 6 | 26 | 96 | 96 | 42,243 |
| Both models agree, Qwen first | 64 | 6 | 26 | 95 | 96 | 42,002 |
| Calibrated early acceptance | 64 | 6 | 26 | 94 | 96 | 41,784 |
| Two of three, both always queried | 67 | 14 | 15 | 96 | 96 | 42,243 |
| Two of three, Llama first | 67 | 14 | 15 | 96 | 40 | 29,998 |
| Two of three, Qwen first | 67 | 14 | 15 | 39 | 96 | 29,663 |

The shortlist retained 47/48 common targets and 45/48 overshadowed targets. The two-of-three rule returned wrong links for three of the four retrieval misses. Two-reader agreement returned a wrong link for one. A candidate that retrieval omitted could never be selected.

Qwen-first and Llama-first produced identical two-of-three decisions on every passage. Qwen-first skipped 57 of 96 heavyweight calls. The sum of the consumed local receipt durations was 146.6 seconds with Qwen first and 217.9 with Llama first. The eager acquisition took 268.4 seconds. The two-of-three rule added three correct links and eight wrong ones compared with full model agreement. Direct Llama returned the most correct links when deferral carried no value.

The calibration rule selected a minimum margin of 0.2099704, skipping six heavyweight reads on 192 calibration passages. On transfer, the margin itself skipped only one additional Llama read beyond the Qwen-first agreement baseline. One invalid Qwen read already deferred before Llama. The 192 new local receipts totaled 42,243 tokens. [Sealed results and route costs](shortlist-confirmation-results.json)
