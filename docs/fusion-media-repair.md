# Repairing a failed cheap-model draft

This fixed probe asks whether one cheap repair can replace immediate escalation after a failed cheap draft. It uses the sole admitted failure among four cheap drafts from the recent emitter and media-parser studies. The other three drafts passed and were outside this failure-only probe.

The same failed media-parser patch is supplied to cheap and strong repair arms with identical original code and public diagnostics. A fresh strong control sees the original task and public tests, without the failed patch or its feedback. All arms use medium effort and exactly one call. The three arms are repeated in reverse order for the second round. All six selections precede final-only grading.

| Arm | Full-suite passes | Usage-priced cost | Cache-normalized cost | Incremental time |
| --- | ---: | ---: | ---: | ---: |
| Cheap repair | 2/2 | $0.001753 | $0.002615 | 34.746s |
| Strong repair | 2/2 | $0.009260 | $0.027490 | 19.551s |
| Fresh strong answer | 2/2 | $0.005128 | $0.020822 | 21.825s |

The predeclared cheap-repair gate **failed**. It requires both cheap repairs to pass the full suite, at least 50% savings in both cost measures against each strong control, and no greater aggregate incremental time than either control.

| Cheap repair relative to | Cost ratio | Normalized-cost ratio | Time ratio |
| --- | ---: | ---: | ---: |
| Strong repair | 0.1893 | 0.0951 | 1.7772 |
| Fresh strong answer | 0.3418 | 0.1256 | 1.5920 |

| Round | Arm | Full suite | Incremental time |
| --- | --- | --- | ---: |
| 1 | cheap-repair | pass | 11.763s |
| 1 | strong-repair | pass | 9.027s |
| 1 | fresh-strong | pass | 10.491s |
| 2 | fresh-strong | pass | 11.335s |
| 2 | strong-repair | pass | 10.524s |
| 2 | cheap-repair | pass | 22.983s |

The cheap repairs reported 937 and 1,912 output tokens, including 870 and 1,552 reasoning tokens. The strong repairs reported 191 and 180 output tokens. This makes reasoning effort a useful next variable to test, but the token counts alone do not establish the cause of the timing difference.

## What this measures

Incremental time includes generation, request preparation, usage audit and public verification. Historical draft generation and its cost are excluded. Final-only grading happens after selection and is also excluded from these timings. These are not end-to-end pipeline timings.

The underlying contract remains the media-parser study’s 26 public tests and one final-only preservation test, including all ten dynamic invalid-input cases. Before generation, the reference was checked again and the saved prefix reproduced the same public failure. No arm consumes another arm’s output.

The probe used 6 physical model calls and 11 native checks, costing $0.016141 in usage-priced spend. Every call was settled and independently audited; source patches and published-workflow decisions were replayed without further inference. Costs are calculated from reported usage and pinned standard rates, not independently verified invoices.

## Scope

- One known failed artifact, one repository, two repetitions. This is a development mechanism probe, not independent-source or production evidence.
- The [earlier media cascade comparison](fusion-media-transfer.md) remains unchanged, including its failed latency gate. This probe cannot turn that result into an end-to-end win.
- Cheap self-repair demonstrates another use of verification feedback; it does not establish cross-model synergy.
- A whole-route comparison must still measure any cheap-repair attempt, remaining strong fallbacks, quality and actual route latency before changing defaults.
- Published workflow revision: `8847538d37c5f4e71df69fc636857e9173c82d22`.
- Protocol SHA-256: `174fe0f4768fb57e3b9f7371fb927b7013024144cbd5117ca2f27af272431884`.
- Result SHA-256: `b479d9a2147e18d1bf0a6e3faf6434c4fb1fe040976a2fcdf785ad5e378c51bd`.
- Raw prompts, completions and native receipts remain local. Hashes identify the local evidence but do not make it fully publicly reproducible.

The models are [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), using Responses at the standard service tier. Gateway defaults and deployment are unchanged.
