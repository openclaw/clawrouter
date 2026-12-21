# Where a fixed number of heavy reads helps

The target here is a forced entity choice under a batch budget. We score the expected benefit of replacing Qwen's answer with Llama's answer on the same passage. A question can be hard for both models and offer no benefit from escalation. [Value-of-information routing](https://arxiv.org/abs/2612.21516)

The first 48 name pairs from the wide candidate pool supply 96 paired training outcomes. The next 48 names supply 96 transfer passages. Each context gets its own top eight retrieval candidates. We keep cases where the truncated shortlist misses the intended entity. Names, full candidate URIs and normalized passages are disjoint across cohorts. The original archive excludes some source cases without usable candidate scores. [Source and first cohort](shortlist-confirmation.md)

The cheap-reader features are its rank in the semantic/popularity list and whether the lexical TVSM winner agrees with its proposed ID. Use four rank bins (first, second–third, fourth–eighth, invalid). For a training example, gain is +1 when a heavy read alone is correct, −1 when the cheap read alone is correct, and zero otherwise. Smooth each rank bin toward the global mean with eight pseudo-observations. Smooth each bin-and-lexical-support cell toward its bin with the same weight. Rank transfer passages by this fixed estimate and break exact ties by a stable hash of the original passage. The primary policy spends precisely 48 heavy reads. The 25% and 75% quotas are secondary.

The uniform comparator is the exact expected number correct when escalating a uniformly chosen subset of the same size. Its one-sided tail probability counts subsets achieving at least the learned route's net gain, conditional on the observed paired outcomes. The label-informed oracle allocates heavy reads using the known test answers and measures headroom. Other controls use the cheap proposal's archive rank, the archive score gap alone, or just the archive winner on cases that receive no heavy read. A margin-based single-reader route chooses between Qwen and Llama before inference, so the unselected reader has no cost.

```sh
python3 -B budgeted_shortlist.py acquire DATA_DIR shortlist-confirmation-v1.jsonl budgeted.jsonl
python3 -B budgeted_shortlist.py replay DATA_DIR shortlist-confirmation-v1.jsonl budgeted.jsonl --expect-sha256 JOURNAL_DIGEST
```

For the first journal use the sealed first-cohort SHA-256 `85fa1992fbd4d4ff277ec493db7817ab2a1c3ee43ba6e22355bd5e595dd7bdb1`. Every route uses observed tokens from the same two readings of each context. The uniform allocation's token cost is its analytical expectation.

## Transfer results

The Qwen3-Coder-Next sparse reader and the Llama 3.3 70B dense reader each answered 96 new passages locally. Top-eight retrieval retained the intended entity on 92/96 passages. Features use the TVSM winner among the eight presented candidates. The full-pool lexical winner fell outside that shortlist on 16 passages. No outcome was dropped. [Sealed aggregate results](budgeted-shortlist-results.json)

| Route | Correct / 96 | Qwen calls | Llama calls | Tokens |
| --- | ---: | ---: | ---: | ---: |
| Retrieval alone | 53 | 0 | 0 | 0 |
| Qwen alone | 69 | 96 | 0 | 22,040 |
| Llama alone | 73 | 0 | 96 | 21,887 |
| Learned incremental gain, primary quota | 70 | 96 | 48 | 33,114 |
| Uniform allocation, expectation | 71 | 96 | 48 | 32,983.5 |
| Lowest-ranked Qwen proposals first | 73 | 96 | 48 | 33,155 |
| Smallest retrieval margins to Llama, others directly to Qwen | 70 | 48 | 48 | 21,972 |
| Smallest retrieval margins to Llama, others to retrieval | 59 | 0 | 48 | 10,875 |
| Label-informed selection ceiling | 81 | 96 | 48 | 32,772 |

At the primary quota the learned policy fixed six Qwen answers and broke five. Uniform assignment reaches at least that net gain in 74.8% of possible assignments. The simple rank control fixed eight and broke four (25.2% uniform tail). At the secondary 24-call quota the rank control also returned 73 correct, fixing six Qwen errors and introducing two (9.7% uniform tail). It cost 120 calls and 27,721 tokens. Against direct Llama it gained six answers and lost six. Local receipt durations sum to 132 seconds versus 271 for direct Llama at this quota. These timings describe serial model work on this host. The earlier 96-passage calibration panel scored 72 with this 24-call rule versus 77 with direct Llama.

Both readers were right together on 61 cases. Only Llama was right on 12, only Qwen on eight. Of the 15 both missed, they selected the same wrong entity eight times and different wrong entities seven times. Four misses were unavoidable once retrieval discarded the target. Even perfect selection between these two outputs tops out at 81/96. A new source of evidence or a different answer generator would be needed for the remaining cases. The 192 new local calls consumed 43,927 tokens. The transfer journal digest is `d4154a5f25e8dea225af5ad5c6ef751e1292fe37e1c1cdb4a7636e2b140ffa15`.

A post-hoc retrieval diagnostic separates two possible interventions. Expanding from eight to twelve restores all four missing targets on this transfer; appending the best candidates from the two lexical rankers to the original eight restores three. The other eleven joint misses already had the target among the eight. On ten of the fifteen joint misses, at least one of the three full-pool rankers placed the target first. These are ceilings on answer availability. No reader was run on the expanded lists, and choosing which ranker to trust would require another decision.

## Plan a batch without reference answers

The optional rank control accepts a JSON array with one record per cheap-reader proposal. Supply a stable case ID and the eight candidate IDs in the original retrieval order. An invalid or null proposal goes first, followed by lower-ranked proposals. Ties sort by stable case ID. The study used the SHA-256 of the UTF-8 string formed from `shortlist-budget`, a NUL byte, and the original passage. Do not use reference answers to assign IDs.

```json
[
  {"id":"case-a","ranking":["a","b","c","d","e","f","g","h"],"proposal":"a"},
  {"id":"case-b","ranking":["m","n","o","p","q","r","s","t"],"proposal":"s"}
]
```

```sh
python3 -B plan_shortlist_batch.py proposals.json --quota 1
# ["case-b"]
```

Send the selected cases to the designated heavy reader and deliver its answer there. Keep the existing cheap answer on other cases. This command schedules fixed batches offline. A cap on heavy calls can still increase total requests and tokens. The new cohort supports trying rank-based allocation when heavy-reader capacity is scarce. It offers no evidence of a general quality gain over direct Llama.
