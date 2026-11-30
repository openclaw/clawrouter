# Fresh controls on prior mentor rescue tasks

Mentor fusion passed 8/9 fresh trials, compared with 6/9 for independent strong
generation and 3/9 for tiny generation. It cost 2.42 times the strong baseline
and took 2.18 times as long. It also failed one trial the strong model solved.
The frozen acceptance gate failed; this is a quality gain with material tradeoffs,
not a production-qualified routing policy.

The [recorded data](fusion-fresh-transfer-study.json) includes all 27 selected
outcomes, 37 unique calls, per-step costs, and the acceptance checks.

| Task and policy | Full passes | Model cost | Normalized cost | Summed workflow time |
| --- | ---: | ---: | ---: | ---: |
| Gitcrawl quota: tiny | 0/3 | $0.003461 | $0.006089 | 31.208 s |
| Gitcrawl quota: strong | 0/3 | $0.031339 | $0.059307 | 36.830 s |
| Gitcrawl quota: mentor | 3/3 | $0.083610 | $0.072004 | 95.399 s |
| Markdown: tiny | 0/3 | $0.008847 | $0.009586 | 60.171 s |
| Markdown: strong | 3/3 | $0.023550 | $0.040128 | 41.872 s |
| Markdown: mentor | 2/3 | $0.065387 | $0.056669 | 124.268 s |
| vCard: tiny | 3/3 | $0.001587 | $0.002051 | 25.677 s |
| vCard: strong | 3/3 | $0.013592 | $0.018531 | 39.846 s |
| vCard: mentor | 3/3 | $0.016907 | $0.014829 | 39.277 s |
| **All tasks: tiny** | **3/9** | **$0.013895** | **$0.017726** | **117.056 s** |
| **All tasks: strong** | **6/9** | **$0.068481** | **$0.117966** | **118.548 s** |
| **All tasks: mentor** | **8/9** | **$0.165904** | **$0.143502** | **258.944 s** |

## Design and selection

The roster contains exactly the three tasks where earlier
[mentor experiments](fusion-mentor-worker-study.md) showed rescues: Gitcrawl
[`7fab961`](https://github.com/openclaw/gitcrawl/commit/7fab961833229bf3ac932d849f0c165e5b93252e),
Clawdex Markdown
[`e689659`](https://github.com/openclaw/clawdex/commit/e689659e161ef32c966b364fe0811e376d5302a9),
and Clawdex vCard
[`b34f23a`](https://github.com/openclaw/clawdex/commit/b34f23aa37f44f78e8de653955e41459878bc876).
That is deliberate post-hoc selection, not representative sampling or unseen
validation. Three trials per task do not create nine independent tasks.

The earlier studies used a strong review-and-repair control. This follow-up
generates both tiny and strong drafts independently from the original source,
with at most one public-failure repair each. The mentor starts from the same
complete tiny chain, then uses a strong diagnosis, tiny revision, and at most
one public-feedback repair. No cached output or diagnosis enters a fresh trial.
The models are `gpt-6-luna` and `gpt-6.1-terra`, both with low reasoning effort
through one provider.

The task sources and public/full partitions were reused unchanged from their
prior qualified studies. All 27 outputs were selected before full grading.
Public feedback could request repair; full-test results could not. Failed and
null final outputs remained selected and charged. No earlier successful
artifact was restored to hide a failed revision.

## Failure and accounting

The final Markdown mentor repair returned an edit batch that could not be
applied because its source anchor was ambiguous. The whole batch was rejected,
so no final artifact reached full grading. The strong baseline passed that
trial. The validator must retain that rejection; restoring an earlier draft or
loosening the anchor match would change the measured policy.

Across the nine paired trials, mentor fusion gained three successes over strong
on the quota task and lost one on Markdown. It preserved all three tiny
successes and rescued five tiny failures. Its higher aggregate score therefore
does not establish preservation of strong-model successes.

The 37 new calls cost $0.234385. Policy totals include the entire shared tiny
chain in both tiny-only and mentor totals, while provider calls were billed
once. Normalized cost reprices recorded tokens without cache discounts.
Workflow time sums generation and public verification, including failed
attempts, and excludes warmup and final full grading. These totals are
descriptive, not latency guarantees.

The frozen gate required all mentor trials to pass, no lost strong successes,
at least 10% savings in both cost measures, and no more than 20% extra workflow
time. It failed every condition except improving over tiny. Local native
`autoresearch-swarm` BudgetLedger replay reconciled all reservations and
settlements with zero reserved or uncertain charges; this was not live Swarm
scheduling, worker authentication, or promotion.

The result supports further work on bounded failure recovery and evaluating
quality-versus-cost tradeoffs. It does not justify default activation or a
claim that fusion is both stronger and cheaper than fresh strong generation.

## Post-hoc rejected-edit recovery

A separate follow-up removed full grades before scanning all saved outputs.
It admitted one extra tiny-model call only for a mentor output whose entire
edit batch was rejected with a concrete edit-validation error. One of nine
mentor outputs qualified: the final Markdown repair. The decoder's ambiguous
anchor explanation, rejected batch, and preceding candidate's public compiler
feedback became the new request. Prior source was input context, not a restored
selected answer. The edit validator and full suite remained unchanged.

That one call cost $0.001771 and produced an artifact that passed public and
full tests. The other 26 selected outputs and their recorded grades were reused
unchanged. Counting the complete original chains, the recovered mentor policy
passed 9/9 at $0.167675, normalized cost $0.144975, and summed workflow time
272.264 seconds. The same recorded strong baseline remains 6/9 at $0.068481.

This is a post-hoc replay with one new call, not nine fresh confirmation trials.
It preserves the original 8/9 result above and does not satisfy the original
cost and time gates. Its rule used publicly observable edit rejection, but its
design followed the original failure. A new comparison must freeze that rule
before generating candidates to test whether it generalizes. All original
failed calls remain charged; no output was replaced without a new model call.
