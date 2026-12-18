# Current-policy CLI comparison

One fresh same-task pair produced a **49.8% lower observed model cost** for
sequential workers, with both candidates passing 122 checks and independent
source review. The saving is sensitive to caching: ordinary-rate normalization
reverses the result, making sequential 79.1% more expensive. This is not evidence
for promoting sequential routing by default.

The task adds interactive “Submit as draft” to `gh pr create` while preserving
normal submission, issue menus and saved input after a failed push. It uses
`cli__cli-5569` at upstream commit
`b352648259403c0b81dc969512354ec3cb64871e`. The only editable files are
`pkg/cmd/pr/shared/survey.go` and `pkg/cmd/pr/create/create.go`.

## Fresh results

| Workflow | Calls | Model cost (USD) | Ordinary-rate normalized cost (USD) | Qualification |
| --- | ---: | ---: | ---: | --- |
| Joint Luna | 1 | $0.002877 | $0.002443 | 122/122 and source review |
| Sequential Luna | 2 | $0.001443 | $0.004375 | 122/122 and source review |

Both use `openai/gpt-6-luna`, medium reasoning, the same original files and task
brief, and 4,096 total output-token allowance. Joint receives all editable files
at once. Sequential gives each file a 2,048-token stage, verifies the shared
helper against 106 original test events, then supplies that actual artifact to
the caller stage. The final candidate must pass the complete 122-event contract.

The joint call ran first. It reported 17,391 input tokens, including 17,388 cache
writes, and 1,406 output tokens. The two sequential calls reported 32,595 input
tokens, including 32,589 cache reads, and 2,231 output tokens. Prior cache state
and this fixed order were not controlled. Normalization sets observed cache-read
and cache-write counts to zero, retains output usage and service tier, and
reprices each call at the pinned ordinary input tariff. It is an accounting
comparison, not a measured cold-cache experiment.

All three physical calls cost **$0.004320** combined. No response was retried,
repaired, replaced or reused as a new model draw. There was no fallback call.
Costs are client estimates from reported usage and pinned catalog prices;
invoice settlement and native execution cost are not included.

## Qualification and artifacts

Three serial native runs completed: joint final (122 checks), sequential helper
(106), and sequential final (122). Each used the cached Linux ARM64 image,
pinned Go 1.23.5 toolchain, disabled networking, two CPUs and 2 GiB. Containers
and their materialized source/work directories were retired after each run.

The final roster consists of 106 original events and 16 public/preservation
events. One original menu assertion is adapted to the new requested menu;
these are not 122 unmodified upstream assertions. The
[recovery probe](../../benchmarks/fusion/probes/cli-draft-recovery_test.go) includes
unchanged-title/body cases, preventing an incidental body edit from hiding a
missing `MarkDirty()` call. Its earlier positive and negative controls are
explained in the [recovery study](cli-draft-recovery.md).

Independent source review accepted both candidates. Each sets the draft flag
and marks it dirty before pushing; both confirmation paths, existing callers
and saved-draft recovery remain intact.

- [Machine-readable results](cli-current-policy-results.json) record costs,
  tokens, qualification limits and artifact hashes.
- [Joint candidate patch](../../benchmarks/fusion/patches/cli-current-policy-joint.patch).
- [Sequential candidate patch](../../benchmarks/fusion/patches/cli-current-policy-sequence.patch).

Both patches apply to the named upstream commit. They are benchmark outputs,
not proposed changes to the upstream CLI project.

## What this establishes

This comparison replaces the old-policy cheap joint attempt as the immediate
baseline for the [later sequential result](cli-draft-recovery.md). It does not
alter that historical experiment or compare against a fresh strong-model call.
The task, tests and earlier failures were already exposed during development;
this is one fresh pair on that amended scope, not held-out quality evidence.

Sequential has a measured saving in this cache state, while joint uses fewer
calls and wins ordinary-rate normalization. A routing decision needs repeatable
quality and cost evidence across tasks and cache conditions. No production
latency claim, general fusion advantage or default-policy change follows.
