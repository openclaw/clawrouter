# Evaluate Fusion strategies

Use matched, held-out tasks to decide whether a Fusion strategy earns its extra
calls. Compare the strongest single model, a cheaper single model, and the
candidate workflow. Keep failures in the dataset. This tool analyzes completed
runs; it makes no API calls and does not execute generated code.

```sh
node scripts/evaluate-fusion.mjs runs.json --baseline single
```

The command emits JSON to stdout. Input is limited to 16 MiB and 50,000 records.
Unknown fields are rejected. Do not include prompts, answers, secrets or raw
reasoning. Store those separately only when their retention is authorized.

## Input contract

The following tiny synthetic example demonstrates the format. It provides no
evidence that a strategy is better.

```json
{
  "version": 1,
  "evaluationId": "synthetic-example",
  "datasetRevision": "synthetic-v1",
  "graderRevision": "exact-match-v1",
  "split": "test",
  "records": [
    { "caseId": "case-a", "domain": "code", "trial": 1, "strategy": "single", "configurationId": "single-v1", "score": 1, "costMicros": 10, "latencyMs": 100, "callCount": 1, "status": "completed" },
    { "caseId": "case-a", "domain": "code", "trial": 1, "strategy": "panel", "configurationId": "panel-v1", "score": 1, "costMicros": 30, "latencyMs": 250, "callCount": 3, "status": "completed" }
  ]
}
```

- Pin the dataset, grader and full strategy configuration in external versioned
  records. The configuration must identify provider model revisions, prompts,
  reasoning effort, tools, timeouts, retry limits and sampling parameters.
  The analyzer checks consistent identifiers; it cannot prove those external facts.
- Use at least two strategies. Every case/trial must have one record for every
  strategy. Case domains and strategy configurations must remain consistent.
  Missing pairs, duplicates and mixed configurations are errors.
- Use a positive integer trial index. Repeated runs retain the same case ID.
- Score each result between zero and one using executable checks or independently
  audited grading. Runtime failures use `status: "error"` and score zero.
  An incorrect but successfully returned answer is `completed` with its graded score.
- Record total billed `costMicros`, complete end-to-end `latencyMs`, and all
  attempted `callCount` calls, including failed advisers, retries and discarded
  drafts. A rejection before dispatch can have zero calls.
  If cost or grading is unknown, finish that measurement before comparing:
  do not encode unknown as zero or silently drop the run.

## Repair-panel repeats

`evaluateRepairPanel` from `scripts/fusion-repair-evaluation.mjs` converts graded
`runRepairPanel` rows into this evaluator's input and report. Declare the source
mapping before inference. Repeated draw IDs map to the same `caseId` with distinct
`trial` values; use `domain` for their shared source family.

```js
const { input, report } = evaluateRepairPanel(rows, {
  evaluationId: 'repair-development-v1', datasetRevision: 'tasks-v1',
  graderRevision: 'native-v1', split: 'development', baseline: 'strong',
  configurationIds: { cheap: 'small-v1', strong: 'large-v1', fusion: 'cascade-v1' },
  assignments: [
    { id: 'task-a/repeat-1', caseId: 'task-a', domain: 'library-a', trial: 1 },
    { id: 'task-a/repeat-2', caseId: 'task-a', domain: 'library-a', trial: 2 },
  ],
});
```

Every draw needs all three arms. The adapter rejects incomplete or conflicting
mappings and contradictory grades. Failed artifacts retain their calls, cost and
latency with zero score. The exported input contains metrics and declared IDs;
it omits source files, model outputs and test diagnostics. Source tasks receive
equal weight even when their repeat counts differ. The adapter cannot establish
that the supplied mapping was frozen or that tasks are independent.

Actual `costMicros` is the default. For a separate normalized-cost report, set
`costMetric: 'normalizedMicros'` and use a distinct `evaluationId`. This exports
the selected cost basis into the evaluator's `costMicros` field. Preserve the
original panel and both report identities; normalized cost is not billed spend.
Use the exported `input` with `evaluateFusion(input, 'cheap', 'development')` for
the cheap baseline and with `clusteredFusionIntervals` for source-family intervals.

## Read the report

Quality, average cost, average latency and average calls give each case equal
weight, averaging repeated trials within a case first. Total cost includes all
runs. Error rate and p50/p95 latency describe individual runs; percentiles use
the nearest-rank definition. Domain scores and the worst-domain score expose
capabilities that an overall average can hide.

Pairwise wins, ties and losses compare case-averaged scores to the selected
baseline. The score delta has a reproducible 2,000-resample paired bootstrap
interval over cases, with seed 42. A single case produces a null interval.
This descriptive interval is not a power analysis or proof of generalization:
correlated tasks, biased graders and contaminated test sets still invalidate a
claim. Predeclare tolerances, use enough independent cases per domain, and
confirm the selected configuration on a fresh holdout.

Cost and latency comparisons also report mean differences, ratios of case means,
and paired bootstrap intervals. A ratio below one favors the candidate. These
ratios divide the candidate mean by the baseline mean; they do not average
per-case ratios. Each resample keeps the paired strategies together, after
averaging trials within each case. Failed runs retain their cost and latency.

All intervals are null for a single case. A ratio is null when its baseline mean
is zero or the ratio exceeds numeric range. A ratio interval is null if any
bootstrap sample has an undefined ratio; those samples are never discarded.
Differences remain available in that case.
The intervals describe each metric separately, not joint confidence that a
quality, cost and latency gate passes. A favorable point estimate alone does not
establish the required savings.

Choose a measured quality/cost tradeoff, subject to latency and worst-domain
retention constraints. Never promote a configuration solely because a judge
prefers its prose. Keep tuning data separate from the test split.

### Related tasks

For related repairs, assign `domain` to the source file or other predeclared
independence group. Import `clusteredFusionIntervals` from
`scripts/fusion-cluster-intervals.mjs` and call it with the same input and baseline.
It resamples whole domains, keeps paired strategies together, and averages
trials within each task. Tasks retain equal weight; large domains are not reduced
to one equally weighted task. It reports the number of clusters alongside
quality, cost and latency intervals. Fewer than two clusters produce null intervals.

Read these intervals alongside the original task-level report. The grouping must
be chosen before viewing model outcomes. Few clusters, selection bias and
dependence between domains still limit generalization. A zero-loss bootstrap
interval is not a bound on the probability of a future lost success.

Related primary sources:
[TRINITY](https://arxiv.org/abs/2512.04695),
[Conductor](https://arxiv.org/abs/2512.04388),
[inflation-aware routing](https://arxiv.org/abs/2608.13571), and
[FusionEval](https://arxiv.org/abs/2610.30162).

### Predeclared strata

To inspect a frozen routing policy's admitted and bypassed tasks, import
`stratifiedFusionEvaluation` from `scripts/fusion-stratified-evaluation.mjs`:

```js
const result = stratifiedFusionEvaluation(input, 'strong', {
  revision: 'frozen-admission-v1',
  assignments: [
    { caseId: 'case-a', stratum: 'admitted' },
    { caseId: 'case-b', stratum: 'bypass' },
  ],
});
```

Assign every case exactly once using metadata frozen before model outcomes.
The helper rejects missing, duplicate and unknown cases. It returns the full
cohort plus every stratum, with the same paired trials, equal-case weighting,
loss counts and source-clustered intervals. Failures remain in their assigned
group. Repeat with the cheap single-model baseline to expose gains that cheap
execution alone can explain. Development data requires the explicit fourth
argument `'development'`.

The revision identifies externally retained partition evidence; the helper
cannot establish when that evidence was frozen. Subgroup intervals do not
adjust for multiple comparisons. Treat strata as diagnostics, retain the full
cohort as the primary result, and test any newly selected policy on fresh tasks.


For binary scores, `binaryTaskLoss` also counts each task that loses a baseline
success in **any** paired trial. Another trial's gain cannot cancel this event.
`upper95` is the one-sided 95% Clopper-Pearson upper bound on that task-event rate;
it is not a bound on net accuracy loss or on the conditional rate among baseline
successes. Fractional scores produce `null`. Thirty tasks with zero observed
losses still give an upper bound of about 9.5%; repeating those same tasks does
not increase the independent sample size. The bound assumes independent tasks
sampled from the target population and a fixed trial protocol. Correlated source
families, selected tasks, or adaptive tuning invalidate that population claim.
See [NIST's exact binomial limits](https://www.itl.nist.gov/div898/software/dataplot/refman2/auxillar/exacbici.htm).


### Repeated repair-panel execution order

For `runRepairPanel`, give repeated tasks a shared nonempty `sourceId` and a
unique `id` for each draw. The helper rotates cheap, strong, and fusion order
for each occurrence of that source, even when the panel size is divisible by
three. Three occurrences cover each cyclic order; incomplete groups do not
have that balance. Tasks without `sourceId` keep the existing distinct-task
rotation. Declare source identity before execution, not from model outcomes.

`repairPanelSchedule(tasks)` exposes the deterministic schedule before execution.
Each saved selection and grade includes `modeOrder` and `sourceOccurrence`.
These fields describe cyclic order only: they do not establish independent
samples, randomized execution, cold caches, or comparable provider load. All
selections still precede full grading.

The [Mini Crosswords replay](../benchmarks/fusion/fixtures/mini-crossword-crossings/README.md)
compares mixed and single-model pools using the same four clue-generation
calls and an answer-independent crossing check.

The table-answer benchmark executes each worker’s arithmetic expression and
accepts matching integers. Its row-based diagnostic can also require both
workers to use the same operation and cells. The replay counts wrong answers and
abstentions separately and includes a second sample from the larger checkpoint.
See the [WikiTableQuestions replay and CLI](../benchmarks/fusion/fixtures/wikitable-witnesses/README.md).
