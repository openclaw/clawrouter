# Do four more retrieved entities help the reader?

Two earlier studies found eight target entities missing from the top eight across 192 passages. The next four candidates restored seven of those targets to the menu. This study measures what readers actually select once the targets become visible. [Previous retrieval diagnostic](budgeted-shortlist.md)

Use the next 48 disjoint ShadowLink names after the 96 names used in the two previous shortlist studies, in the same fixed order. Each name has two different senses in real passages and the same full pool of 13–30 candidate URIs. The semantic/popularity retriever ranks each passage independently. Show each reader its original eight titles, then append four titles drawn from ranks 9–12 without moving any earlier label. Llama 3.3 70B sees the original presentation order in each block. Qwen3-Coder-Next sees each block in reverse. The passage, instruction and decoding settings are fixed across widths. A target outside all twelve still counts. The source archive omits some records without usable scores. [Source and reader setup](shortlist-confirmation.md)

The registered primary comparison is direct Llama on twelve versus eight. Pair changes by passage and by name. The passage-level two-sided exact test counts discordant answers; two passages share each name. Also report a two-sided sign test on per-name wins and losses. Record changes on existing targets separately from newly visible targets. Paired tests for secondary arms are descriptive.

Two serving comparisons use the same judgments. First, widen before calling the model only when one of the two lexical rankers places a candidate from ranks 9–12 first in the full pool. Second, accept Qwen's top-eight answer when it matches the retrieval winner, otherwise ask Llama on twelve. Compare with exactly the same trigger sending the unresolved cases to Llama on eight or Qwen on twelve. For agreement-only answering compare all four combinations of the readers' menu widths, deferring on disagreement or invalid output. Agreement here charges both readers on every passage.

## Results on 96 fresh passages

| Route | Correct | Wrong | Deferred | Qwen calls | Llama calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Llama, eight | 74 | 22 | 0 | 0 | 96 | 20,905 |
| Llama, twelve | 77 | 19 | 0 | 0 | 96 | 25,369 |
| Llama, lexical width selector | 78 | 18 | 0 | 0 | 96 | 21,858 |
| Qwen, eight | 65 | 31 | 0 | 96 | 0 | 20,931 |
| Qwen, twelve | 71 | 25 | 0 | 96 | 0 | 25,718 |
| Qwen, lexical width selector | 69 | 27 | 0 | 96 | 0 | 21,968 |
| Qwen agrees with retrieval, else Llama on twelve | 76 | 20 | 0 | 96 | 49 | 33,903 |
| Same trigger, Llama on eight | 73 | 23 | 0 | 96 | 49 | 31,646 |
| Same trigger, Qwen on twelve | 69 | 27 | 0 | 145 | 0 | 34,108 |
| Two-reader agreement, both on eight | 60 | 10 | 26 | 96 | 96 | 41,836 |
| Two-reader agreement, both on twelve | 63 | 6 | 27 | 96 | 96 | 51,087 |

Of the 96 targets, 89 were in the first eight, six were added at twelve, and one was still absent. Wider Llama recovered four of the six added targets. Among targets already present it fixed one and broke two, yielding five gains, two losses and 89 unchanged correctness outcomes overall. Five names improved, two regressed and 41 tied (two-sided exact p = 0.453 at either level). Wider Qwen recovered five newly visible targets, fixed two already available and lost one. The lexical selector widened 20/96 menus and used 953 extra tokens over Llama-eight. This encouraging secondary result needs replication. Mixed-menu agreement and all paired comparisons are in the [aggregate results](retrieval-width-results.json).

The [published batch planner](budgeted-shortlist.md) also ran unchanged on the eight-candidate readings. It scored 71 with 24 Llama calls and 96 Qwen calls, compared with uniform allocation's expected 67.25 and direct Llama's 74. It fixed seven Qwen answers and broke one, using 26,142 tokens. With 48 Llama calls it scored 73 against a uniform expectation of 69.5. At 24 heavy calls the earlier calibration panel scored 72 versus Llama's 77, the first transfer 73 versus 73, and this panel 71 versus 74. Across the two transfer panels that is 144/192 with 48 heavy calls versus 147/192 with 192 direct Llama calls. Total requests were higher under the planner.

## Reproduce

Reuse the pinned ShadowLink source cache and the two local model tags. The 384 distinct local calls consumed 92,923 tokens. Aggregate JSON contains no passage or completion text.

```sh
python3 -B retrieval_width.py acquire DATA_DIR retrieval-width-v1.jsonl
python3 -B retrieval_width.py replay DATA_DIR retrieval-width-v1.jsonl --expect-sha256 dac9eb3fafb2025000f7dcd0aa61d243f72c3d964c173a7843ffbfd7446d1fe1
```
