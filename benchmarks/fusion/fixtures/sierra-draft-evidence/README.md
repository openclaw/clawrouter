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
