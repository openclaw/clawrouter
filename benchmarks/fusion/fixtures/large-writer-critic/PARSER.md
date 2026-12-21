# Give the reviser the actual JavaScript error

Six of eight original drafts submitted applicable edits that produced a JavaScript syntax error. Two others had different failure modes. The Qwen pretty-bytes draft loaded but failed two public checks. Its camelcase response reached the output cap and supplied no usable patch. Eligibility was frozen from these eight draft receipts before reading the revision grades.

The ordinary revision gets the original request, draft and public verdict. Eligible diagnostic revisions receive that complete request plus one native Node parser error, the applied line number and up to two neighboring lines on either side. Each excerpt maps to original lines or the original range it replaced. The same writer and a peer independently receive this identical message. Ineligible blocks reuse the original evidence-only revision in every policy. There are two logical calls per block, including the draft.

The verification runs the submitted edits against the public and held inputs, reconstructs the public acceptance decision, and rechecks selected camelcase edits with the unchanged upstream suite. The per-input gained and lost indices refer to the zero-based ordering in `tasks.py`. A pair of patches can have the same total and still disagree on individual inputs.

The two-call experiment uses the public primary report and the original native journal. Regrade the published edit artifacts with the source cache prepared by the primary study. The exact replay additionally needs both sealed local journals. Use the exact Node version in the result for byte-for-byte native replay. Upstream versions can change diagnostic text.

```sh
python3 -B parser_feedback.py verify "$cache" | diff - parser-upstream.json
python3 -B parser_feedback.py replay "$cache" | diff - parser-results.json
python3 -B -m unittest -q
```

## Results

| Two-call policy | Solved / 8 | Raw revisions executed / 8 | Selected held checks / 308 | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ordinary revision | 0 | 1 | 35 | 31,394 | 5,046 |
| Parser evidence to original writer | 1 | 2 | 66 | 32,292 | 4,923 |
| Same evidence to peer | 0 | 0 | 29 | 32,981 | 5,409 |

Qwen repaired its own invalid ms edit with the diagnostic. It passed the three public checks and 28 held inputs. A separate retrospective check ran the 47 upstream ms test bodies on all six selected ms patches. The fixed revision passed 47/47, the parent passed 46/47 and the Qwen diagnostic repair passed 47/47. The test bindings use Node assertions under Deno to cover the upstream suite's strict equality, throws and does-not-throw expectations. The original Mocha/expect.js runner was not used. The other five selected ms patches could not run the suite. No selected camelcase patch completed its upstream suite.

One repository improved and none lost a full solve. This misses the prespecified two-repository threshold for generalizing the policy. The twelve additional calls ran on the same local models at zero new paid inference. Each policy incurs sixteen logical calls across eight blocks.

```sh
python3 -B ms_suite.py --fetch "$cache" | diff - ms-upstream.json
```
