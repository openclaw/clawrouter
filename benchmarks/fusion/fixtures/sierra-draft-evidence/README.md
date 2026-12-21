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

| Actor | Full histories fitting 24,000 | Source packets fitting | Required-document recall, recent search snippets | Blind ID order | BM25 | Tasks with all required documents, BM25 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5.5 xhigh | 0/73 | 72/73 | 15.05% | 6.90% | 24.04% | 3/73 |
| Opus 5 max | 0/73 | 72/73 | 10.45% | 5.50% | 19.65% | 3/73 |

Recall is the fraction of each task's required IDs present, averaged over all 73 tasks. A GPT run without a standalone draft and an Opus visible conversation over budget each score zero. At the same limit, BM25 raised/tied/lowered recall versus the most recent fitting KB passages on 35/20/18 GPT tasks and 35/30/8 Opus tasks. Both recent-snippet arms included every required ID on two tasks. Recency uses prior direct search responses with an ID, score and at least 80 non-whitespace content characters; every selected snippet must fit in full. The catalog-order control uses the same entire source collection and JSON representation as BM25. The packet supplies document contents; matching an ID alone cannot establish that the model used the document correctly.

After the blind comparison, we measured a capacity ceiling by giving a separate selector the required IDs and packing the shortest required documents first. Each retained ID has equal weight and the serialized JSON is charged in UTF-16 units. This oracle averaged 86.63% recall for GPT and 76.91% for Opus, fitting the full required set on 34 and 27 tasks respectively. Both retrieval and available space constrain the result.

Run `node holdout.mjs INDEX_DIRECTORY SIMULATION_DIRECTORY DOCUMENT_DIRECTORY`. Use the same index and individual simulation paths described above with the object IDs and compressed digests in `holdout.json`. Supply the unchanged `data/tau2/domains/banking_knowledge/documents` directory from the exact evaluator commit. The replay verifies the complete Git tree before ranking. [Sierra evaluator documents](https://github.com/sierra-research/tau2-bench/tree/fc0055dc4e0a316c3f83133267fbd6faaa770992/data/tau2/domains/banking_knowledge/documents)
