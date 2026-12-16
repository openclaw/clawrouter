# Same-model controls for TOML edit union

The known TOML development case retains its mixed-model advantage under an exhaustive same-model pairing control. All six Luna/Luna pools and all six Sol/Sol pools fail full grading; all four original Luna/Sol pools pass. Each pool contains two distinct saved responses. This is a retrospective result on one exposed case, not a general model-fusion advantage.

A subsequent [verified edit-subset experiment](fusion-verified-edit-subset.md) recovered all four Sol drafts by removing one damaging edit. The comparison below remains valid for its add-only operator; it does not establish that mixed models were inherently necessary.

| Candidate pool | Full-suite passes | Mean attributed model cost per pool | Mean cache-neutral cost per pool |
| --- | ---: | ---: | ---: |
| Luna + Luna | 0/6 | $0.003126 | $0.004953 |
| Sol + Sol | 0/6 | $0.036599 | $0.075407 |
| Luna + Sol | 4/4 | $0.019862 | $0.040180 |

The [original evaluation](fusion-edit-union-evaluation.md) reported the four mixed pairs. This control uses the same eight responses: four from GPT-6 Luna and four from GPT-6.1 Sol, at medium reasoning. It enumerates every unordered pair within each model and rechecks the four original mixed pairs through the published operator at commit `81f733c7ca1328db3fdb197c33e6d62f767e21f3`.

## What the operator actually did

All Luna drafts pass the public probe but fail full grading. Within-model Luna donor edits overlap the selected base edit, so each pool retains one incomplete draft. None of the Sol drafts passes public verification, so the operator has no admissible base for a Sol/Sol pool. It returns no candidate rather than inventing a repair.

Every mixed pool starts from its public-passing Luna draft and accepts one complementary Sol edit. It rejects another donor edit on public failure and skips overlapping edits. All four selected outputs are byte-identical to the earlier successful outputs. The current retained-source-digest API preserves that result; the historical operator derived those digests internally.

This controls the number of supplied generations within this particular operator. It does not show that Sol cannot solve the task with different prompting, sequential self-review, edit-subset search or another composition algorithm. In particular, failure to find a public-passing base limits what the Sol/Sol result can establish.

## Evidence and accounting

The run validates the original eight stages' saved records, code and edit boundaries against their audited provider responses. Source digests come from the original frozen task input. The published operator and its dependency files are pinned by commit and SHA-256. All 16 public selections are saved before requesting their selected artifacts' full-grade results. Historical full outcomes were already known; the selector receives only public verdicts.

Fifty verifier lookups reused receipts after checking the exact source closure, test entry points, build tags, fixture directory, expected skips, runtime and test outcomes. This required zero new model calls and zero new native invocations. The private audit reproduced every selection and result from the frozen inputs.

The eight original physical calls cost $0.079449, already accounted for in the original experiment. Each response appears in three same-model pools and one mixed pool. Pool-attributed costs therefore overlap and must not be summed as new spending. Candidate counts are equal; money budgets are not. Cache-neutral cost prices all input at the ordinary rate and removes both cache-read discounts and cache-write premiums.

The [machine-readable result](fusion-same-model-results.json) contains all pair memberships, costs, decisions, source hashes and receipt references. It also includes links and hashes for eight candidate patches and four successful mixed-output patches. Those patches expose the actual edits; raw prompts and private receipt contents are not a standalone reproduction package.

## Limits

There is one exposed source task, eight historical responses and heavily overlapping pools. The six combinations in a group are not six independent experiments. The choice to study this case follows its earlier positive result. All models are from one provider; this does not test cross-provider or cross-family orchestration. No new latency measurement, production qualification, Worker behavior or deployment change is claimed. Broader source evaluation still includes the negative results in the [multi-source study](fusion-multisource-evaluation.md).
