# Emitter workflow comparison

This fixed two-block comparison tests the published diagnostic workflow against a cheap-first verified cascade on one emitter regression. The source had already been exposed by a preceding invalid run; the results are development evidence, not unseen-source or production qualification.

Both routes use the same original code, seven public tests, one final-only preservation test, and existing isolated runtime. The diagnostic route starts with GPT-6.1 Sol and can repair a failed artifact; the cheap-first route starts with GPT-6 Luna and can fall back to a fresh Sol draft. Route order alternates between blocks. Direct-model controls are each route’s actual first draft. All eight selections are fixed before full-suite grading.

| Route | Full-suite passes | Usage-priced cost | Cache-normalized cost | Total route time |
| --- | ---: | ---: | ---: | ---: |
| Diagnostic, strong first | 2/2 | $0.002654 | $0.010672 | 15.193s |
| Verified cascade, cheap first | 2/2 | $0.000349 | $0.000729 | 16.223s |

The prospective cheap-first efficiency gate requires 2/2 full passes, no quality loss versus diagnostic, at least 20% lower usage-priced and normalized cost, and no higher total route time.
Gate result: **failed**. Cost ratio: 0.1315; normalized-cost ratio: 0.0683; route-time ratio: 1.0678.

| Block | Route | Full suite | Calls | Route time |
| --- | --- | --- | ---: | ---: |
| emitter-1 | diagnostic | pass | 1 | 8.177s |
| emitter-1 | cheap-cascade | pass | 1 | 7.989s |
| emitter-2 | cheap-cascade | pass | 1 | 8.234s |
| emitter-2 | diagnostic | pass | 1 | 7.016s |

Cheap-first fallbacks: 0/2. Diagnostic cheap-repair attempts: 0/2. Direct Sol passed 2/2; direct Luna passed 2/2.

Both cheap drafts passed without escalation. This supports cheap-model sufficiency on this case, not cross-model synergy.

The completed run used 4 physical model calls and 7 native checks, costing $0.003003. Costs come from reported token usage and pinned standard rates, rather than a separate billing-invoice audit. Normalized costs remove cache discounts. Route time includes generation, validation, branch logic and caller overhead; direct-prefix timings are generation components and are not used as route latency.

## Invalid run and correction

A preceding run mistakenly passed read-only `package.json` context into the edit decoder. That rejected valid source patches before native grading. The run was stopped, all five calls settled, and its performance comparison was discarded. It cost $0.014489. Offline re-decoding with only declared editable sources admitted all five saved patches; each passed the public and full suites. That recovery does not supply route-time evidence.

The corrected comparison uses fresh generations and preserves the original task, models, efforts, two-block design and efficiency gate. An integration test now exercises a Responses-format answer with both editable source and read-only package context. A separate regression distinguishes a candidate’s module-loading exception from an incomplete test receipt.

## Scope and reproducibility

- One repository and one bug class, with two stochastic repetitions. The second study follows model exposure in the invalid run. No broader generalization claim follows.
- The eight original emitter cases use the explicit Node assertion adaptation described in [source qualification](fusion-heldout-source-qualification.md). One unchanged preservation case remains final-only.
- No gateway default or deployment changes. The strong-first workflow still has a separate formatting-repair development result; this comparison does not invalidate or generalize it.
- Published workflow revision: `8847538d37c5f4e71df69fc636857e9173c82d22`.
- Corrected protocol SHA-256: `77553dc8cc2b068eb5b7e3425cc8fe31d82935ff59c203c05f8d24c7bc94f632`.
- Corrected result SHA-256: `6e26e739ce2d9c3e24b7b66dc4f1350192204b15f997fa0e196d6fd06142457c`.
- Raw receipts remain local. Recorded response usage, source edits and actual published-workflow decisions were independently replayed without additional model calls. Hashes identify those artifacts but do not make the full study publicly reproducible.

Rates were checked against the [Luna model documentation](https://developers.openai.com/api/docs/models/gpt-6-luna) and [Sol model documentation](https://developers.openai.com/api/docs/models/gpt-6.1-sol). Drafts use medium reasoning effort; diagnostic strong repairs use low effort. All calls use the Responses API at the standard service tier.
