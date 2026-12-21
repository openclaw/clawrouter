# Can a reviewer see the observations behind a frontier model's draft?

This offline replay uses recorded GPT-5.5 (xhigh) and Claude Opus 5 (max) dialogues from Sierra's public `banking_knowledge` simulation. Both submissions used the same 97 task definitions, evaluator revision `fc0055dc`, GPT-5.2-low user simulator and configured seed 300. We froze 24 tasks by the lowest SHA-256 of `fusion-draft-evidence-v1/` followed by the task ID and took trial zero from both models regardless of its score. Each recorded trial in the sample has seed 626729.

| Actor | Drafts with tool evidence | Eligible under text-only review | Complete at 24,000 | Complete at 200,000 | Projected UTF-16 units, min–max |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPT-5.5 | 24/24 | 0 | 0 | 8 | 25,171–716,962 |
| Claude Opus 5 | 24/24 | 0 | 0 | 7 | 93,326–380,503 |

The last standalone assistant text is the draft. We keep the visible user and assistant text through that point and assistant-requested tool observations, then append the same revision instruction. The projection excludes private simulator actions, provider internals, hidden task criteria, later turns and the environment's separate system policy. Adding caller system instructions would consume more space. For each admitted dialogue the replay checks that the native adviser history contains every projected turn in order. The projection marks 33 dialogues for the single-writer fallback even at the maximum; the replay does not exercise provider or Worker admission. These counts measure input coverage. The actors worked independently; the archives contain no cross-model critiques or revised answers.

## Reproduce

Use Node with native TypeScript support. Run `node replay.mjs INDEX_DIRECTORY SIMULATION_DIRECTORY` from this directory. The replay reads local archives and checks all SHA-256 digests before parsing. It prints aggregate counts only.

Public source root: [Sierra submission archives](https://sierra-tau-bench-public.s3.us-west-2.amazonaws.com/). Under `submissions/<submission>/trajectories/banking_knowledge/`, save the **compressed bytes** of `results.json` as `INDEX_DIRECTORY/<submission>-bank-index.json`. Save each listed `simulations/<id>.json` as `SIMULATION_DIRECTORY/<id>.json.gz`. The two submission directory names are `gpt-5-5_sierra_2026-05-05` and `claude-opus-5_sierra_2026-08-04`. The replay pins both indexes; `sample.json` pins the 48 individual objects. Source identifiers and hashes are sufficient to reproduce this result without committing customer-simulator transcripts.

## Held-out source selection at the default allowance

The remaining 73 tasks formed a separate test set. We used trial zero for each actor regardless of grade, excluded the earlier 24 task IDs, and ranked all 698 documents from the simulator's public knowledge base. BM25 saw only the customer's visible turns before the draft. It never received the task's required-document list, reward, private simulator instructions or assistant draft as search terms. Each reviewer and matched writer received the same final revision instruction with selected whole documents. This replay checks the native reviewer projection and assembled writer request offline. No model generated a critique or a new answer.

| Actor | Full histories fitting | Eligible packets | Reverse passage order | Newest search, native hit order | Blind catalog order | Full-catalog BM25 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5.5 xhigh | 0/73 | 72/73 | 21.78% | **26.19%** | 6.90% | 24.04% |
| Opus 5 max | 0/73 | 72/73 | 14.82% | 18.04% | 5.50% | **19.65%** |

Percentages are macro recall: the fraction of each task's required document IDs present, averaged over all 73 tasks. A GPT run without a standalone draft and an Opus visible conversation over budget each score zero. BM25 versus newest search with native hit order improved/tied/regressed on 18/26/29 GPT tasks and 26/25/22 Opus tasks. Both methods included every required document on 3/73 tasks per actor.

The reverse-passage comparator reproduces the earlier pilot's ordering while preserving complete IDs, including punctuation. The stronger search baseline reads search responses newest first and respects the search engine's order within each response. Both use actual direct search results with an ID, score and at least 80 non-whitespace content characters; each selected snippet must fit. Blind catalog order and BM25 use the same full source collection, corpus validation and JSON representation. An additional comparison feeds the unique IDs from newest-search/native order to the caller helper in `given` order and supplies their whole catalog documents. This scored 24.85% for GPT and 17.55% for Opus. Source inclusion measures access; the resulting revision was not scored.

After the blind comparison, we measured a capacity ceiling by giving a separate selector the required IDs and packing the shortest required documents first. Each retained ID has equal weight and the serialized JSON is charged in UTF-16 units. This oracle averaged 86.63% recall for GPT and 76.91% for Opus, fitting the full required set on 34 and 27 tasks respectively. Both retrieval and available space constrain the result.

**What failed in these workflows?** A separate retrospective check compared each pinned index grade with its simulation's native reward breakdown. Opus passed 35/73. Of its 38 failures, 37 missed the database-state check alone and one missed the action check alone. GPT passed 31/73 with one ungraded infrastructure run; its 41 failures comprised 37 database-state misses and four action misses. Only one case per actor included an explicit natural-language assertion in its reward basis. No failing case missed that assertion. In 33 failures per actor, neither the assistant nor the simulated user issued another tool call after the standalone draft. Earlier language could still have affected subsequent behavior. These grades measure whole workflows and do not isolate the factual quality of a rewritten final message.

Run `node holdout.mjs INDEX_DIRECTORY SIMULATION_DIRECTORY DOCUMENT_DIRECTORY`. Use the same index and individual simulation paths described above with the object IDs and compressed digests in `holdout.json`. Supply the unchanged `data/tau2/domains/banking_knowledge/documents` directory from the exact evaluator commit. The replay verifies the complete Git tree before ranking. [Sierra evaluator documents](https://github.com/sierra-research/tau2-bench/tree/fc0055dc4e0a316c3f83133267fbd6faaa770992/data/tau2/domains/banking_knowledge/documents)
