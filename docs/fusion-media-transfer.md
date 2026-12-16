# Media-type workflow comparison

This prospective comparison uses a cached media-type parser regression whose source was excluded from recorded campaign inputs before its first model call. The exclusion covers the recorded evidence, not pretraining or unrecorded conversations. Two blocks are repeated draws on one repository; they are not two independent tasks.

The published strong-first diagnostic workflow is compared with a cheap-first verified cascade. Both receive the same original code and 26 public tests, including ten dynamically generated invalid-input cases. A 27th, unchanged preservation test is reserved for final grading. Route order alternates, and all eight selections precede full grading.

| Route | Full-suite passes | Usage-priced cost | Cache-normalized cost | Total route time |
| --- | ---: | ---: | ---: | ---: |
| Diagnostic, strong first | 2/2 | $0.015090 | $0.020872 | 23.091s |
| Verified cascade, cheap first | 2/2 | $0.003334 | $0.011449 | 34.366s |

The predeclared cheap-first efficiency gate **failed**. It requires full success in both blocks, no loss versus diagnostic, at least 20% savings in both cost measures, and no increase in total route time.
Observed ratios: usage-priced cost 0.2209; normalized cost 0.5485; route time 1.4883.

| Block | Route | Full suite | Calls | Route time |
| --- | --- | --- | ---: | ---: |
| media-1 | diagnostic | pass | 1 | 13.646s |
| media-1 | cheap-cascade | pass | 2 | 27.622s |
| media-2 | cheap-cascade | pass | 1 | 6.743s |
| media-2 | diagnostic | pass | 1 | 9.445s |

Direct strong drafts passed 2/2; direct cheap drafts passed 1/2. Cheap-first needed a fallback in 1/2 blocks. The diagnostic workflow attempted cheap repair in 0/2 blocks.

The failed cheap draft trimmed only the branch used when no parameter separator was present, leaving the regression’s extracted media type unchanged. The strong fallback trimmed the isolated media-type portion and passed the full suite.

## Qualification and controls

The historical repair is [jshttp/media-typer at cad1a541187f40aafb62ca52935c5e27a34dc8d0](https://github.com/jshttp/media-typer/commit/cad1a541187f40aafb62ca52935c5e27a34dc8d0). The repaired source passes all 27 original cases; its parent fails exactly the extra-whitespace regression in both public and full suites.

The historical assertion package was unavailable locally. An explicit adapter retains all 33 assertion sites and dynamic registrations. Its comparison rules were checked against the declared should.js 4.0.4 implementation: primitive-wrapper handling, inherited property lookup and legacy string-value comparison, descending property reads, and regex matching against the exception message. This is an adapted test environment, not a claim that the original dependency environment was reproduced.

Before generation, all 31,504 baseline evidence files were byte-verified. The added 25 files and nine earlier model requests were checked for source overlap, then the two new qualification protocols were verified to contain no model requests. The test adapter and source projection were pinned. No source archive, dependency, model weight or compute host was acquired.

The paid comparison used 5 calls and 9 native checks, costing $0.018424. Each call was settled from reported token usage; all generated patches and workflow selections were independently replayed. Cost estimates use the pinned standard pricing rather than a separate invoice audit. Route time includes generation, verification and caller overhead. Direct-control timing measures generation only and does not enter the route-time gate.

## Limits and evidence

- One source and two repetitions support a narrow result. The first block makes the source part of recorded exposure for subsequent blocks. No production or broad source-generalization claim follows.
- The [earlier emitter result](fusion-emitter-transfer.md) remains separate, including its failed latency gate. No threshold was changed to accommodate either result.
- Gateway defaults and deployment are unchanged.
- Published workflow revision: `8847538d37c5f4e71df69fc636857e9173c82d22`.
- Protocol SHA-256: `8720088b27382317aaf65633fc3843c938c409322f793dbdac1cf06c4daf0123`.
- Result SHA-256: `fa8f4ae68ecc570000f0ca8a64ddd72abd6ad9995cf83e6b757d65ba8bf28d7e`.
- Raw prompts, completions and native receipts remain local. These hashes identify evidence but do not make the full study publicly reproducible.

The models are [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol). Drafts and fresh fallbacks use medium effort; diagnostic strong repairs use low effort. Calls use the Responses API at the standard tier. Historical assertion references: [wrapper handling](https://github.com/shouldjs/should.js/blob/4.0.4/lib/util.js), [property checks](https://github.com/shouldjs/should.js/blob/4.0.4/lib/ext/property.js), [equality](https://github.com/shouldjs/should.js/blob/4.0.4/lib/eql.js), and [exception checks](https://github.com/shouldjs/should.js/blob/4.0.4/lib/ext/error.js).
