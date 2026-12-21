# Can a different edit contract produce a correct candidate?

The [December patch error-budget study](https://arxiv.org/abs/2612.30224) separates missing candidates from selection losses by grading intermediate patches. [CodeMonkeys](https://arxiv.org/abs/2501.14723) combines independently generated patches with execution-based selection. A [December controlled multi-agent study](https://arxiv.org/abs/2612.28759) reports that strong single-agent controls often match multi-agent systems at comparable test-time compute. These studies motivate two distinct measurements here.

1. Audit every distinct draft, third-call revision and fourth-call edit from the primary experiment. Apply the actual edit to its actual base, grade each submitted candidate against all four registered groups and count repositories with any complete fix. Include invalid submissions as failures and deduplicate shared native request IDs. This is an oracle upper bound on selecting one submitted candidate. Hidden outcomes cannot be used for real-time routing.
2. Buy one direct source-anchored draft per model and repository, six calls total. Reuse both pinned local models and the three pinned packages, identical task briefs, worked examples, source numbering, seed, temperature, context and 768-token output ceiling. Change only the edit contract, JSON schema and caller that applies the response. Use the shipped exact source-anchor applicator. Match case and indentation at the specified line. No fuzzy matching, recovery, retries, reviewer or hidden-test feedback. Compare with the six recorded numbered-range first drafts. An inapplicable patch gets zero on every group. Track output cap stops, applicability, execution, complete fixes, upstream and transfer counts, and token use.

Freeze this comparison before generating anchored drafts. The primary benchmark and the second-draft results were known when we chose this follow-up. Absolute performance on these three related repositories is exploratory. Count a format-only improvement as a replicated repair gain only if it adds complete fixes on two repositories for the same family without losing one. A working edit format alone cannot establish a fusion win.

## Results

No complete patch existed among the 24 distinct range-edit submissions. These comprise two drafts, three revisions and three final attempts per issue. Sixteen applied, twelve executed the public examples and eight stopped at the output cap. The best upstream scores among all eight candidates per task were 14/15 for indent-string, 2/5 for parse-ms and 9/16 for round-to. The unchanged parents pass 14/15, 3/5 and 13/16 respectively. This pool has no full-solve opportunity for any selector. A new edit can change that ceiling.

| First-draft format, six calls each | Applied | Changed source | Executed | Full fixes | Capped | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Numbered line ranges | 4 | 3 | 3 | 0 | 2 | 5,740 | 2,307 |
| Strict exact source anchors | 0 | 0 | 0 | 0 | 2 | 5,878 | 2,666 |

Four completed anchor submissions failed strict application. The other two, Qwen on parse-ms and round-to, exhausted 768 tokens in both formats. One executable range draft was an empty edit list on indent-string, so it merely returned the failing parent. Both schemes permit a submitted replacement to leave source bytes unchanged. The range contract also accepts an empty list. The table distinguishes acceptance from actually changing code.

[Paired drafts](anchor-results.json) include all six source-anchor outputs normalized to JSON, when complete, and the corresponding range metrics. [Candidate coverage](candidate-coverage.json) identifies shared request IDs and grades every candidate in the original pool. Regrade with the same nine checked sources as the primary study. The verify command replays published patches; native token and stop metadata require the private sealed journal for independent reproduction.

```sh
python3 -B candidate_coverage.py "$cache" | diff - candidate-coverage.json
python3 -B anchor_drafts.py verify "$cache" | diff - anchor-results.json
python3 -B anchor_drafts.py replay "$cache" | diff - anchor-results.json
```
