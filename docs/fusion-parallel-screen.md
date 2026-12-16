# Parallel drafts against conditional strong review

The [adaptive cascade](fusion-adaptive-cascade.md) recovered correctness but its serial stages missed the cost and latency target. This experiment launches cheap and strong drafts together, then checks whether the cheap model adds useful coverage against a strong-only route that reviews failures.

## Fixed policy and controls

For each of the same three exposed tasks, the candidate launches one cheap draft and one strong draft concurrently. Every started request settles before selection. Public verification runs serially in one native workspace. The candidate chooses a public-passing cheap draft first, otherwise a public-passing strong draft, otherwise one strong review of its failed strong draft. A missing artifact receives an explicitly labelled admission retry.

An independent strong draft provides the direct control. The conditional strong control stops after that draft passes public verification; otherwise it uses one strong review. The unconditional self-review control always obtains the review. That extra comparison call is charged to the physical experiment, but excluded from the conditional route's cost and elapsed time when the direct draft passes. A failed review cannot replace a passing control prefix.

Six outcomes per task are fixed before any full-suite grading. The eighteen outcomes include both individual candidate drafts, the parallel policy and all three control policies. No full-suite result changes the chosen artifact or dispatches another call. Candidate and control phase order alternates across Kong, repr and TOML. The existing qualified contexts, source revisions, verifiers, medium reasoning settings and OpenAI-native model pool are preserved.

The bounded implementation reserves both child requests before dispatch, uses a separate journal for each worker with the same prior balance, awaits sibling settlement and adds each child's cost delta exactly once. It does not cancel the losing draft or assume any cancellation savings. The maximum is fifteen model calls, thirty-six native checks and a $5 stage cap. Exact-file full-suite receipt reuse is recorded.

## Gate and measurement

The candidate must pass all three full suites, lose no source against either strong control, and obtain at least one real cheap rescue over its own parallel strong draft. It must also show positive overlap between the two actual API POST intervals on every source and use no more aggregate charged cost, normalized cost or measured route time than the conditional strong control.

The parallel policy's timer includes both settled requests, both serial public checks and any required review. The two individual candidate rows report generation-plus-own-verification components; they are not separately executed routes and exclude waiting for the sibling. Conditional and unconditional strong routes use their own measured phases. API overlap uses request start through response headers, not just child-process lifetimes. Price-normalized estimates reduce cache-pricing confounding; they are not invoices.

A passing gate would only justify whole-panel replication. These tasks have already been exposed in earlier experiments. Published receipt hashes and consistency tests cannot independently authenticate private provider or native execution. The experiment does not qualify a production default.

## Research context

[GitHub Copilot Fusion](https://docs.github.com/en/copilot/concepts/models/copilot-fusion) documents single, cascade and critique patterns, with parallel critics followed by writer revision. This experiment evaluates parallel independent drafts; it does not reproduce GitHub's orchestrator. [Google's speculative cascades](https://research.google/blog/speculative-cascades-a-hybrid-approach-for-smarter-faster-llm-inference/) combine token-level speculation with deferral, which differs from these black-box API calls. [RLM-Cascade](https://arxiv.org/abs/2606.22840) reports savings driven partly by bypassing costly verification on simpler requests; its reported workload results are not reproduced here.

## Result

The parallel policy passed all three full suites, as did conditional strong review and unconditional strong self-review. It used 5.0% less charged cost, 15.4% less normalized cost and 0.6% less aggregate route time than conditional strong review. **The gate failed:** there were zero cheap rescues. Every parallel strong draft already passed its full suite, including TOML, where the policy selected the passing cheap draft.

| Policy | Full passes | Charged estimate | Normalized estimate | Attributed time |
| --- | ---: | ---: | ---: | ---: |
| Parallel cheap draft component | 1/3 | $0.005218 | $0.010032 | 96.5 s |
| Parallel strong draft component | 3/3 | $0.054598 | $0.156232 | 112.9 s |
| Parallel policy | 3/3 | $0.059816 | $0.166264 | 129.8 s |
| Independent direct strong | 2/3 | $0.049608 | $0.151242 | 104.4 s |
| Conditional strong review | 3/3 | $0.062993 | $0.196418 | 130.7 s |
| Unconditional strong self-review | 3/3 | $0.113339 | $0.314996 | 213.1 s |

The two component rows are not standalone route measurements. The independent TOML draft needed a review; the parallel strong TOML draft did not. This variation between strong-model draws explains why the aggregate comparison cannot establish a contribution from the cheap model. Within the parallel group, the strong draft alone passed everything.

| Source | Selected draft | POST overlap | Policy/control charged cost | Policy/control time |
| --- | --- | ---: | ---: | ---: |
| Kong | Strong | 34.0 s | 1.18× | 1.36× |
| repr | Strong | 19.0 s | 1.16× | 1.03× |
| TOML | Cheap; strong also passed | 17.0 s | 0.58× | 0.71× |

The run used twelve new model calls, nine fully settled groups and twenty-seven native checks. Physical estimated model spend was $0.173155, leaving $47.853348 in the campaign budget. Private replay checked every generation receipt, native receipt, selection and group delta without new execution. Every admitted patch was reapplied byte-identically. The [complete result](../test/fixtures/fusion/parallel-screen-results.json) retains all attempts, source outcomes and accounting identities.

Parallel execution is working, but this panel does not establish useful model complementarity. The next distinct hypothesis is whether a cheap model can repair a failed strong draft using concrete verifier feedback. That comparison should share the same strong prefix between policies, avoiding the independent-draw confound seen here.
