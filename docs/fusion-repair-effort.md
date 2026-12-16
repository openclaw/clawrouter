# Reasoning effort for formatting repairs

The [shared-prefix experiment](fusion-cheap-rescue.md) found a genuine cheap TOML repair, but its route took longer than matched strong repair. This diagnostic compares low and medium reasoning effort for both models on three frozen failing drafts.

## Fixed comparison

Each draft comes from the same exposed TOML source and formatting contract: the failed strong fallback in the adaptive cascade, the failed direct draft in the parallel study, and the failed strong prefix in the shared-prefix study. Their artifact hashes differ. They are three candidate artifacts from one bug class, not three independent tasks or fresh holdouts.

Each receives four independent repairs: cheap/low, strong/low, cheap/medium and strong/medium. Every repair gets the same original faulty artifact and public diagnostics. No repair sees another repair or full-suite feedback. The output budget and other request settings stay fixed. Cheap and strong calls at the same effort run concurrently; effort-pair order alternates across the three drafts. Every started request is reserved and settled before the next pair.

One reference warmup and three public-failure qualifications precede model work. All twelve outcomes are selected before full grading. The maximum is twelve model calls, twenty-eight native checks and a $5 reservation cap, with exact-artifact full-suite reuse recorded.

## Gate and limits

Cheap/low must pass all three full suites and have no higher aggregate charged cost, normalized cost or measured repair time than both strong/low and cheap/medium. Timing includes the repair call's own child process and its own public verification; historic prefix generation is excluded. Both models contend in the same paired request window. These are incremental repair measurements, not live route or service-load benchmarks.

A pass would justify a new whole-panel prospective route test and replication. It would not qualify production, generalize to other failure classes, or alter the failed gates from prior studies. Published patches, hashes and consistency checks do not independently authenticate private provider or native execution.

## Result

Cheap/low failed one full suite and passed two. All three other settings passed all three. The predeclared cheap/low gate therefore failed; it also missed the charged-cost comparison against cheap/medium.

| Repair setting | Full passes | Charged estimate | Normalized estimate | Incremental repair time |
| --- | ---: | ---: | ---: | ---: |
| Cheap, low effort | 2/3 | $0.007542 | $0.006216 | 30.5 s |
| Strong, low effort | 3/3 | $0.144131 | $0.117626 | 37.1 s |
| Cheap, medium effort | 3/3 | $0.004428 | $0.009024 | 67.4 s |
| Strong, medium effort | 3/3 | $0.032840 | $0.133556 | 63.7 s |

The charged and normalized columns differ substantially because of observed cache pricing. Lower effort does not necessarily produce a lower observed bill in this paired run. Normalized estimates remove the cache discount using the frozen tariffs; neither column is a provider invoice.

Cheap/medium is a secondary cost signal: it passed every artifact, used 86.5% less charged cost and 93.2% less normalized cost than strong/medium, and took 5.8% more repair time. Strong/low was faster than cheap/medium and passed everything. Thus the observed choice is a cost/latency tradeoff, not one universally superior setting. This secondary comparison does not replace the failed primary gate.

The experiment used twelve new model calls and twenty-eight native checks. Physical estimated spending was $0.188941, leaving $47.494871. Private replay checked all twelve generation receipts, six settled pairs, reference and prefix qualifications, repair checks and full grading without new execution. Every admitted patch reapplied byte-identically. The [complete result](../test/fixtures/fusion/repair-effort-results.json) retains each setting and outcome.

This supports further testing of cheap medium-effort repair for formatting failures. It does not justify lowering cheap-model effort globally or deploying a formatting router from three correlated artifacts. The next prospective policy must decide repair eligibility from public diagnostics and compare against the faster strong/low control on complete routes.
