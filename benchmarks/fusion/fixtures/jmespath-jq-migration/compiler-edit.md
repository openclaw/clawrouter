# Repairing a reusable compiler using one public failure

The first Qwen 80B compiler emitted a filter which turned an empty projected list into null. Freeze a matched edit before looking at aggregate transfer outcomes. The calibration query `inventory[?ready].label` is outside all three benchmark panels. Give Qwen 80B and Llama 70B the identical original compiler, query, emitted filter and one observed counterexample. Ask for bounded literal replacements against the Python source, with the exact expected match count for each replacement. Use seed 241, temperature 0.35, 12,288 context tokens, at most 896 output tokens, and a 300-second read deadline for both editors. Reject incomplete, ambiguous and syntactically invalid edits. Count every editor call.

Require the proposed compiler to fix the disclosed failure and preserve all original passes on four inventory examples: an active plus an inactive record, an empty inventory, an absent inventory, and an active record missing its label. The editors see only the empty-inventory failure. Measure direct patched compilation and public-checked use of the patch against the unchanged parent on the 42 original, 42 transfer and 16 AWS queries. The guard has no access to any held check. Compare each editor at one parent plus one edit call, once per reusable library, and report when either fails. No new per-query model calls. This is a predeclared follow-up to a discovered defect in a specific program.

Before inspecting panel scores, fix the caller's delivery rule. Try the first Qwen compiler, its accepted Qwen edit, its accepted Llama edit, the second Qwen compiler and the recovered Llama compiler, in that order. Emit the first query that passes all supplied public checks. Abstain when none passes. Identical source or filter strings can share native computation. Report delivered complete suites, delivered held failures and abstentions on each of the three panels. The combined library uses four compiler attempts (one without a returned answer) and two edit calls up front. At query time the caller uses the native runtimes and zero model calls.

Also measure one optional recovery action on the 42 transfer queries with a registered per-query informed Qwen response. Freeze before inspecting these responses. After the compiled pool abstains, call that per-query writer once. Deliver its output only if the raw filter or its exact code-span interpretation passes every supplied public check. Compare with asking that writer on every query under the same delivery condition. Record serving model calls, delivered full solves, wrong deliveries and abstentions. Do not assign a live inference price to the locally measured work.

### Resolving an ambiguous edit with execution

Both returned proposals failed strict admission. Llama named an exact string with four occurrences and claimed two. Qwen omitted match counts; three literal targets existed and one did not. Preserve those results. Before measuring the effects on the panels, run a secondary intervention that treats each proposed literal as a separate hypothesis. Enumerate single-site edits only, at exact matches of the model-supplied old text, at most four target occurrences per operation and four operations per editor. Retain syntactically valid distinct programs in proposal order and ascending source offset. On the four inventory checks, require the disclosed failure to pass and every parent pass to survive. Among qualifying programs select the most passing checks, breaking ties by enumeration order. Freeze the chosen implementation before grading its historical, transfer and AWS outputs. No transfer labels, fuzzy text matching or additional model draws. Report strict admission and execution-selected patching separately. The supplemental checked caller tries these variants after the parent and the strictly admitted edits, before independent unedited compilers.

### Stress the delivery gate before returning a filter

The four-example caller returned 13 transfer filters but only five passed the entire suite. On AWS, none of four deliveries passed every held case. Freeze a separate conservative gate on the same frozen candidates. Generate additional documents from only the caller's first public input. Use bounded, deterministic type substitutions at the root value and nested collection paths. Put a fresh identifying member in each probe so its byte representation cannot silently coincide with a held document. Obtain expected values from JMESPath and discard probes on which the reference raises a domain error. Check per-query disjointness with held documents after probe construction, without consulting held outputs. Recompute delivery, delivery errors, abstentions, conditional direct calls, and correct answers lost by the stronger gate. Compare at fixed model artifacts; extra native executions are real work. These are synthetic tests added after the weak gate was observed. Report both gates even if the stricter one only suppresses answers.

### What the editors changed

Neither editor supplied an admissible strict edit. The Llama edit identified the right code but claimed two matches for a literal that occurred four times. Of four possible placements, only the fourth satisfied all four inventory checks. The Qwen edit had three candidate placements. Its empty-list fix also changed the result on a missing field, which disqualified it.

Applying the execution-selected Llama edit to the Qwen compiler yielded 5/42 full original solves, 6/42 new compliance solves and 1/16 AWS solves. The unedited Qwen compiler scored 5/42, 5/42 and 0/16. These are two additional queries from one diagnosed defect. In both cases, choosing the incumbent whenever it passed the four public examples hid the improvement.

### What the caller actually delivered

Each cell shows fully correct deliveries / incorrect deliveries / abstentions. An incorrect delivery passed all checks used for selection and failed at least one reserved input. Serving calls exclude the six one-time compiler and editor attempts, including the timeout. No additional paid inference was used.

| Panel | Gate | Compiler library only | Library + informed Qwen on a miss | Always ask informed Qwen | Serving calls (hybrid / always) |
| --- | --- | ---: | ---: | ---: | ---: |
| Original (42) | 4 examples | 5 / 8 / 29 | — | — | — |
| Original (42) | 4 examples + probes | 5 / 0 / 37 | — | — | — |
| New compliance (42) | 4 examples | 5 / 8 / 29 | 7 / 8 / 27 | 3 / 2 / 37 | 29 / 42 |
| New compliance (42) | 4 examples + probes | 2 / 0 / 40 | 3 / 0 / 39 | 1 / 0 / 41 | 40 / 42 |
| AWS CLI (16) | 4 examples | 0 / 4 / 12 | — | — | — |
| AWS CLI (16) | 4 examples + probes | 0 / 0 / 16 | — | — | — |

The extra native checks used 781 new documents on original, 794 new documents on transfer, 356 new documents on aws. Reference outputs came from JMESPath. Every probe was disjoint from the evaluation documents for its expression. The four-example gate informed the decision to build the supplemental gate, so results on these same queries are exploratory.

On the new compliance panel, the four-example gate gave the hybrid 4 paired gains and 0 paired losses against the always-direct control. Calling Qwen only on misses used 18,648 input and 55,786 output tokens across 29 calls. Always-direct used 26,659 input and 70,697 output tokens across 42 calls.

On the new compliance panel, the supplemental gate gave the hybrid 2 paired gains and 0 paired losses against the always-direct control. Calling Qwen only on misses used 25,402 input and 70,635 output tokens across 40 calls. Always-direct used 26,659 input and 70,697 output tokens across 42 calls.

Replay the published comparison with `node edit-score.mjs | cmp - edit-results.json`. The native caller and its example command are in the fixture README. Running it on representative documents can expose translation errors. A passing set of examples cannot certify equivalence on arbitrary JSON.

The stricter hybrid skipped two particularly short Qwen responses. It saved 62 of 70,697 output tokens (0.09%) and 2.1 of 1,294.8 summed model-server seconds. Native verification adds work. This run does not establish a latency improvement. Charging all six construction attempts to this first batch gives 46 model calls for the strict hybrid and 35 for the four-example hybrid, versus 42 for either always-direct control. A later batch can reuse the library.
