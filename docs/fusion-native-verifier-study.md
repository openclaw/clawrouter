# Native Fusion: combined syntax verification replay

Combining syntax admission and public tests in one isolated sandbox reduced
summed verification wall time by **35.24%** across 113 saved model attempts.
All verdicts, assertion counts and artifact-admission decisions matched the
separate-sandbox path. All 120 parent/reference control checks also matched.
This is a verification-only development result, not a measured reduction in
model cost, end-to-end workflow time or production latency.

| Measurement | Separate syntax sandbox | Combined sandbox |
| --- | ---: | ---: |
| Saved attempts | 113 | 113 |
| Total verification seconds | 198.483 | 128.547 |
| Mean verification seconds per attempt | 1.756 | 1.138 |
| Syntax rejections retained | 1 | 1 |
| Source-exception rejections retained | 3 | 3 |

The median per-attempt saving was **25.82%**. The combined path was faster
on 108 of 113 attempts; the five slower pairs remain in the result.

## Method

The replay retained every decoded attempt from the initial
[artifact-aware study](fusion-artifact-aware-study.md): 113 calls across
90 workflows, 30 historical tasks and 14 repositories. Replaying existing
artifacts required **zero model calls**. Attempts are correlated observations
from the same historical tasks, not 113 new tasks or holdouts.

The original path created a syntax-only sandbox, ran Node syntax checks,
closed that sandbox, then created the native public-test sandbox. The
combined path staged the same task and candidate edits in the public-test
sandbox, checked syntax there, then ran tests only after syntax passed.
The native adapters already exposed this option; this study qualifies it
for this cohort rather than changing a serving default.

Before paired timing, all 120 parent/reference checks ran with combined
syntax admission. They retained the existing valid/pass/fail decisions and
native assertion counts in both public and full-test views. All then-saved
attempts were replayed through both paths, alternating which path ran first.
Each path included its own setup, execution, protection checks and cleanup.

| First path | Pairs | Reduction in summed verification time |
| --- | ---: | ---: |
| Separate sandbox | 57 | 22.38% |
| Combined sandbox | 56 | 44.80% |

The frozen gate required exact verdict/count/admission parity and at least
15% lower summed paired verification time. It passed. Syntax receipts bound
the selected source bytes, paths and runtime image. Semantic comparison
retained validity, pass/fail, assertion totals, exit status, pending counts,
problem classifications and source-failure policy/kind. Timing, diagnostic
text and the fresh source-exception nonce were excluded from equality.
Both paths kept the same syntax and test timeouts and protected test files.

## Incomplete first attempt

An earlier run stopped on a bounded `node --check` command timeout before
producing an aggregate. It supplied no accepted timing result. That run also
exposed a checkpoint gap: control results were saved only after the complete
control set. The runner was changed to persist each successful control and
record the active case on failure. The complete predefined cohort was then
rerun with the same timeout limits; no completed timing pairs were available
to carry forward from the failed run.

The original failed-run evidence remains private. No timeout was relaxed,
new runtime downloaded or additional machine allocated. The completed rerun
preserved one syntax rejection and three source-exception rejections; those
four rejected artifacts were not treated as successful source admission.

## Scope and next use

This was one completed sequential local replay on an existing isolated,
network-disabled runtime. Host load and staging costs affect the timing.
Order-balanced results support the observed component gain but do not prove
its size on other tasks, machines or concurrent workloads. Passing controls
and saved attempts does not establish universal equivalence of module
resolution or arbitrary task layouts.

The [machine-readable evidence](fusion-native-verifier-study.json) includes
all 113 timing pairs, 120 control outcomes, order summaries and frozen
protocol/result digests. It omits private task source, prompts, raw output and
harness implementation. It supports arithmetic and paired-outcome checks,
not independent end-to-end reproduction.

Subsequent experiments on this exact qualified cohort can select the combined
path. Existing model-cost and workflow-time measurements remain unchanged;
the saving is not subtracted retrospectively from them. Production routing,
provider settings and deployment behavior are unchanged.
