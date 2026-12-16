# Repair reasoning-effort comparison

This predeclared probe tests lower reasoning effort on the same known failed media-parser patch used in the [previous repair study](fusion-media-repair.md). The primary candidate is Luna with no reasoning effort; low effort is a separately reported secondary candidate. Medium-effort Luna and Sol are controls.

All eight frozen requests have identical input, output schema and output-token cap; only model and reasoning effort differ. Each arm makes one repair call per round. The second round reverses arm order. All eight selections precede final-only grading.

| Arm | Full-suite passes | Usage-priced cost | Cache-normalized cost | Incremental repair time |
| --- | ---: | ---: | ---: | ---: |
| Luna, none | 2/2 | $0.000891 | $0.001278 | 13.251s |
| Luna, low | 2/2 | $0.001251 | $0.001637 | 18.812s |
| Luna, medium | 2/2 | $0.000886 | $0.001955 | 25.165s |
| Sol, medium | 2/2 | $0.005872 | $0.028450 | 25.846s |

Primary gate (none): **failed**. Secondary gate (low): **failed**.
Each gate requires 2/2 full passes; no higher usage-priced or normalized cost than medium Luna; at least 20% lower aggregate time than medium Luna; no higher time than medium Sol; and at least 50% savings in both cost measures versus medium Sol. A secondary success does not change the primary result.

The none candidate missed only the usage-priced cost condition: $0.000891 versus $0.000886, a difference of five microdollars. Its first call reported 5,942 cache-write tokens, while both medium-Luna calls used cache reads for that prefix. The normalized result removes those cache-price differences; the original gate remains failed. The low candidate also missed the usage-priced cost condition.

| Candidate | Cost / medium Luna | Normalized / medium Luna | Time / medium Luna | Time / medium Sol |
| --- | ---: | ---: | ---: | ---: |
| Luna, none | 1.0056 | 0.6537 | 0.5266 | 0.5127 |
| Luna, low | 1.4120 | 0.8373 | 0.7475 | 0.7279 |

| Round | Arm | Full suite | Incremental time |
| --- | --- | --- | ---: |
| 1 | Luna, none | pass | 7.210s |
| 1 | Luna, low | pass | 10.833s |
| 1 | Luna, medium | pass | 11.667s |
| 1 | Sol, medium | pass | 12.537s |
| 2 | Sol, medium | pass | 13.309s |
| 2 | Luna, medium | pass | 13.499s |
| 2 | Luna, low | pass | 7.979s |
| 2 | Luna, none | pass | 6.042s |

## Token observations

| Arm | Output tokens, both calls | Reported reasoning tokens, both calls |
| --- | ---: | ---: |
| Luna, none | 174 | 0 |
| Luna, low | 894 | 432 |
| Luna, medium | 1531 | 1394 |
| Sol, medium | 467 | 363 |

Token counts help describe the observed runs. Two repetitions of one artifact cannot establish a general causal latency law.

## Method and limits

- One already-exposed source and one failed artifact, repeated twice. This is an incremental repair experiment, not independent-source or production qualification.
- All arms receive the same original source, failed edit batch and public diagnostics. There is no feedback from another arm.
- Public verification uses 26 original cases; a 27th preservation case is final-only. The reference and saved failure are rechecked before inference.
- Incremental time includes generation, usage audit and public verification. Historical draft generation and final-only grading are excluded. Full-pipeline latency and quality remain unproven.
- The run used 8 model calls and 16 native checks, costing $0.008900 from reported usage and pinned rates. All response ledgers, decoded patches and published-workflow decisions were independently replayed without additional calls. Billing invoices were not independently checked.
- Earlier failed latency gates remain unchanged. Gateway defaults and deployment are unchanged.
- Published workflow revision: `8847538d37c5f4e71df69fc636857e9173c82d22`.
- Protocol SHA-256: `1725d0e3ca44443a9bd409e7c3f7141d939e47363cf8b07881c989ad8bf0d246`.
- Result SHA-256: `cbfaf5fa70d0b08ceadc71a0283f4b22297c061e5f26069ff1547a389d268d28`.
- Raw prompts, completions and native receipts remain local. The hashes identify evidence but do not make the complete experiment publicly reproducible.

The [Luna model documentation](https://developers.openai.com/api/docs/models/gpt-6-luna) lists the tested none, low and medium effort settings. The strong control uses [Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol) at medium effort. All calls use Responses at the standard tier, with a 4,096-token output cap.
