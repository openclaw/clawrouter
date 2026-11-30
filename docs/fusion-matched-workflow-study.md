# Fusion against a matched strong-model workflow

Fusion passed 8/9 trials at 34% of the strong-only workflow's billed cost and
42% of its normalized cost. The strong-only workflow passed 9/9. Fusion passed
the frozen cost and time gates but failed the all-pass and strong-success
preservation gates. This is a measured quality–cost tradeoff, not equivalent
quality at a lower price.

The [recorded data](fusion-matched-workflow-study.json) contains all 27 selected
outcomes and 52 unique call charges. This fresh comparison extends the
[recovery confirmation](fusion-admission-confirmation.md) by giving the strong
control the same review-and-revision structure as fusion.

| Task and policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| Gitcrawl quota: tiny | 0/3 | $0.001364 | $0.005941 | 26.812 s |
| Gitcrawl quota: strong workflow | 3/3 | $0.154769 | $0.176944 | 92.496 s |
| Gitcrawl quota: fusion | 2/3 | $0.017242 | $0.069270 | 81.251 s |
| Markdown: tiny | 0/3 | $0.005567 | $0.007735 | 49.059 s |
| Markdown: strong workflow | 3/3 | $0.113366 | $0.125899 | 124.161 s |
| Markdown: fusion | 3/3 | $0.059561 | $0.052515 | 100.607 s |
| vCard: tiny | 1/3 | $0.001264 | $0.002073 | 22.036 s |
| vCard: strong workflow | 3/3 | $0.015662 | $0.025656 | 36.503 s |
| vCard: fusion | 3/3 | $0.019417 | $0.017465 | 50.860 s |
| **All tasks: tiny** | **1/9** | **$0.008195** | **$0.015749** | **97.908 s** |
| **All tasks: strong workflow** | **9/9** | **$0.283797** | **$0.328499** | **253.160 s** |
| **All tasks: fusion** | **8/9** | **$0.096220** | **$0.139250** | **232.718 s** |

## What was matched

Both reviewed policies could use at most six calls. Each began with fresh
generation and at most one public-failure repair, followed by a review, a
revision, at most one public-failure repair, and at most one recovery from a
concretely rejected edit batch. Empty or rejected reviews retained the existing
candidate. Failed revisions stayed selected; there was no silent restoration
of an earlier successful answer.

The strong workflow used `openai/gpt-6.1-terra` for every stage. Fusion used
`openai/gpt-6-luna` for generation and revisions, with the strong model reviewing
its candidate. Both used low reasoning effort, the same review prompt, the same
public checks, and the same caller-side workflow implementation. The tiny-only
control reused the complete initial tiny chain, without review. Shared calls
were billed once and charged to each policy that depended on them.

This matches workflow structure and maximum call count. It does not match
observed call count, tokens, cost, or intermediate candidates. Those are
measured outcomes. Neither policy used all of its allowed stages in every trial,
and neither exercised rejected-edit recovery in this run.

## Selection and remaining failure

The protocol was frozen before generation. All 27 outputs were selected before
full grading, and only public feedback could drive revision. No earlier answer
or review was supplied. Original source and test partitions were unchanged.

The roster is the same three previously exposed rescue tasks used in the prior
studies. Selection was deliberate and post-hoc. These are three tasks with three
repetitions each, not nine independent tasks or unseen validation. The study
uses one provider and cannot establish benefits from provider diversity.

Fusion preserved its one tiny success and rescued seven tiny failures. Its
remaining failure was the third quota trial: the final candidate passed public
checks but failed the full check for refreshing core quota after a repository
read. The mentor had identified a token-rotation concern; that revision did not
complete the required quota behavior. The strong workflow passed the same
trial. A valid edit and a public pass therefore remain insufficient quality
signals for automatically selecting the cheaper policy.

The frozen gate required all fusion trials to pass, no lost strong successes,
at least 10% savings in both cost measures, and at most 20% extra workflow time.
Fusion's cost ratios were 0.339 billed and 0.424 normalized; its workflow-time
ratio was 0.919. It met these efficiency thresholds but failed both quality
thresholds. The earlier result and its acceptance decision remain unchanged.

## Accounting and implementation checks

The 52 unique calls cost $0.380017. Policy totals include all failed and shared
attempts. Normalized cost removes cache discounts. Workflow time sums generation
and public verification, excluding warmup and final full grading; it is not a
latency guarantee. Fusion was more expensive and slower on vCard in this run,
despite lower pooled totals.

An offline replay of all 18 reviewed policies matched 32 review/revision request
bodies, decoded artifacts, final selections, and complete policy costs through
the public API. It made no new provider or native-test calls. This verifies the
adapter integration rather than adding a new quality measurement.

The pinned `autoresearch-swarm` BudgetLedger reconciled all 52 calls with zero
reserved or uncertain charges. Its evaluation validator admitted 27 complete
native-result projections and rejected 135 corrupted variants. This was local
ledger replay and self-reported schema projection, not live Swarm scheduling,
authenticated worker execution, or scientific promotion.

The next useful improvement must recover missed task requirements without
spending away the cost advantage. These results do not qualify a default router
policy, and they do not change the gateway's Single or Panel modes. The reviewed
mentor workflow remains an opt-in caller API.
