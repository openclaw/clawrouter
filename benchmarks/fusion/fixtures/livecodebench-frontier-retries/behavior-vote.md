# Executable agreement beyond the published examples

On 40 previously studied problems every R1 draw passed the statement examples. Fourteen of its 400 programs still failed the official suite. Can another model identify a better R1 sample when the caller can generate legal inputs but has no expected outputs? [CodeT](https://arxiv.org/abs/2207.10397) uses execution agreement in code selection. Here the input generator is deterministic and uses the problem's declared argument constraints. There is no learned judge.

Use all 40 disjoint tasks from the [four-checkpoint study](large-partners.md). The earlier aggregate grades are known. Register the input generators, quorum, draw order and endpoints before computing agreement. This is a follow-up on the same checkpoint pool. For each task construct 24 small inputs, with a frozen choice of shapes, boundary cases, ties and seeded random values. Checkpoints do not see them. A complete, correctly typed output vector and a pass on all statement examples are needed to vote. Normalize unordered peak-index lists before comparison. Missing or invalid outputs abstain; two failures never count as agreement.

Primary: compare an R1 anchor, Claude check and independent R1 tiebreaker with three distinct R1 draws. If the anchor and second program agree, keep the anchor. Otherwise switch to the third program only if the second and third agree on a complete vector and the anchor lacks that vector. In all other cases keep the anchor. The third program is always R1 in this comparison. Report results with three scheduled calls in both arms and the mean calls if a caller skips an unnecessary tiebreaker. If the second program abstains it cannot form the required quorum with a third, so its tiebreaker can be skipped too.

Secondary: run the same rule for three GPT draws, GPT then Claude then R1, and GPT then R1 then R1. Report direct/third benchmarks, pair disagreement, actual beneficial and regressive switches, task-level gains and losses against the same-family vote, and how many full-suite successes were available among the three programs in hindsight. Average over all eligible ordered draw triples within each task (no repeated index for the same checkpoint), then average tasks. The independent upstream full-suite label is used only after a decision. These are logical model calls on archived 2023 questions. There are no billed prices or production time measurements.

As an implementation control, replay the pre-existing `runAgreementCascade` decision for the same three proposed draws. Treat an eligible signature as its native pass and signature equality as its comparison. This controller uses the fallback after a failed first attempt or an unconfirmed first pair. Report its full-suite success and calls as a supplementary comparison; its admission and early-stop rules differ from the quorum.

## Forty-task result

| Anchor / second / third | Final full-suite pass | Direct anchor | Three candidates contain a success | Calls with early stop | Shipped fallback pass / calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| R1 / R1 / R1 | 96.965% | 96.500% | 99.063% | 2.037 | 96.965% / 2.037 |
| R1 / Claude / R1 | 96.922% | 96.500% | 98.833% | 2.029 | 96.922% / 2.132 |
| GPT / GPT / GPT | 60.708% | 59.250% | 63.979% | 2.085 | 60.708% / 2.085 |
| GPT / Claude / R1 | 83.550% | 59.250% | 98.250% | 2.298 | 92.550% / 2.103 |
| GPT / R1 / R1 | 92.033% | 59.250% | 98.278% | 2.397 | 92.531% / 2.100 |

For an R1 anchor, agreement on unlabeled executions recovered some wrong answers that passed every statement example. R1/Claude/R1 corrected an expected 0.422 percentage points of anchors with no observed regressions. Its overall score was 0.043 points below three R1 draws; one task favored the mixed vote and one favored the same-model vote. Repeating R1 improved 0.486 points and lost 0.021 points. These gains require over two calls per problem and come from a previously evaluated set. They do not establish a provider-diversity advantage. The third-alone control for both R1 variants was 96.50%.

With GPT first and Claude second, forcing the final R1 to agree with the weaker second model was costly. The shipped fallback scored 92.55% versus 83.55% for quorum, and direct R1 scored 96.50%. No change to the routing default is warranted from this panel.

Complete and example-qualified vectors respectively covered 398 and 281 of 400 GPT draws, 389 and 359 Claude draws, and all 400 R1 draws. Program runs share an input generator but no expected output or reference solution. The digest records equality of a complete ordered response vector for a task. A vector can correspond to an incorrect implementation. Input size, correlated errors and historical checkpoint contamination limit the inference.

```sh
python3 -B behavior.py "$cache" | cmp - signatures.jsonl
node --test behavior-replay.test.mjs
node behavior-replay.mjs | cmp - behavior-results.json
```
