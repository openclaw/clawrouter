# Selecting frontier repairs with examples from audio callers

A local Qwen3-Coder-Next (79.7B total parameters, Q4_K_M) wrote examples for two audio adapters. Starting with GPT-6 Luna and switching only on a distinguishing caller check recovered six repairs on the original grading suites. Starting with GPT-6.1 Sol recovered zero. The 14 pairs are repeated attempts on **two** historical tasks.

| Caller | Distinct pairs | Luna alone | Luna then check | Sol alone | Sol worker runs requested |
| --- | ---: | ---: | ---: | ---: | ---: |
| OpenRouter JSON transcription | 5 | 0 | 2 | 5 | 4 |
| Deepgram prerecorded audio | 9 | 5 | 9 | 9 | 4 |
| Total | 14 | 5 | 11 | 14 | 8 |

The eight escalated Sol runs contained 42 native requests. The Deepgram policy matched Sol's 9/9 for an estimated $0.402 in worker calls against $0.798 for Sol alone. OpenRouter accounted for all three remaining misses. Across both tasks the staged worker estimate was $0.805 against $1.232 for Sol and $0.087 for Luna alone. These estimates reuse historical request charges. They exclude the local checker, latency and infrastructure. The study incurred $0 in new provider charges.

## What was frozen

The generator received the public adapter contract, a sanitized fixture and the actual OpenClaw caller at revision `31ad71a8`. It received neither candidate, reference implementation nor test outcomes. One deterministic local request per adapter produced 12 JSON examples each. The independent wrapper calls only the adapter functions named in the contract and checks observable fields, wire data and ordering. Reference qualification takes place before candidate replay. [OpenRouter caller](https://github.com/openclaw/openclaw/blob/31ad71a8addc1d42fbc5478f7e114860f5cbf6c7/extensions/openrouter/media-understanding-provider.ts) · [Deepgram caller](https://github.com/openclaw/openclaw/blob/31ad71a8addc1d42fbc5478f7e114860f5cbf6c7/extensions/deepgram/audio.ts) · [Query serializer](https://github.com/openclaw/openclaw/blob/31ad71a8addc1d42fbc5478f7e114860f5cbf6c7/extensions/deepgram/audio-query.ts)

- OpenRouter retained 11 cases. Qwen expected JPEG to be a valid audio format. The pinned reference rejected that example. The empty starting module had no callable API. [Adapter contract](https://github.com/openclaw/clawrouter/blob/0b4dc554641781ecf26bc784ec1db371f44b1209/docs/openrouter-transcription-contract.md)
- Deepgram retained six cases. Two exceeded the generator's input grammar, two duplicated the adapter model in a way the frozen caller would overwrite, and two disagreed with the qualified reference at numeric limits. The starting source failed the retained legacy-keyword rejection. [Adapter contract](https://github.com/openclaw/clawrouter/blob/de8f1a6212d194630cdb9dfc103cefd40baf7605/docs/deepgram-prerecorded-contract.md)

The historical archives contained 19 paired attempt slots with both outcome files. In all five excluded slots Luna hit its tool limit, while Sol completed and passed. Luna spent $0.066836 on those incomplete runs. A separate availability calculation sends a missing Luna submission to Sol. Across all 19 slots that policy delivered 16 passing repairs for $1.305984 against 19 for $1.666382 with Sol alone. It escalated 13 of 19 runs. The first table conditions on both proposals completing. For the other 14, the native request identified each worker, the graded file-set hash matched the submitted source, and the full native suite completed with its expected test count and a compiler verdict. The checks ran twice from immutable source bundles in offline Node 24.22.1 containers. The two runs produced identical selection receipts. Replaying every pair with contract rejection independent of JavaScript exception class produced the same receipt as the original plain-Error check. The selector keeps the incumbent if both pass or both fail. If the incumbent fails and the second passes every qualified case, it switches. An unavailable execution supplies no vote.

At the same expected worker spend across all 19 slots, selecting Sol on a fixed 76.17% of runs and Luna on the rest yields **15.66 expected solves**. Choosing those probabilities separately for the two known callers yields 16.52 if optimized retrospectively on this panel. The staged policy delivered 16. These are expected values from historical costs and scores, not new model runs. They leave a narrow or negative margin depending on the comparator.

## Replaying the evidence

Run from the repository root with Node 24.22.1 and Python 3. The bundled examples and current adapter modules can be exercised directly. Substitute the pinned adapter revision, including its local dependencies, to reproduce the reference check. Execute archived or generated source in an isolated environment. The historical candidate sources are represented by their file-set hashes in `panel.json`. The public report recomputes the selection and worker costs from those per-pair observations.

```sh
dir=benchmarks/fusion/fixtures/frontier-audio-callers
node "$dir/replay.mjs" openrouter worker/openrouter-transcription.ts "$dir/openrouter.json"
node "$dir/replay.mjs" deepgram worker/deepgram-prerecorded.ts "$dir/deepgram.json"
python3 "$dir/report.py"
```

## Research behind the comparison

DPIAgent separates understanding a reported bug from writing its reproducer. Its GPT-5 result rose from 81.76% to 86.17% with test selection on SWT-Bench Verified. That measures reproducer success. Here the separate question is whether a qualified example actually distinguishes two frontier repairs. A December audit against executed SWE-agent test suites found little predictive value in disagreement among four reward models. These results favor measuring corrections and discarded correct parents explicitly. [DPIAgent](https://arxiv.org/abs/2608.23341) · [Auditing the Winner](https://arxiv.org/abs/2612.22849)

A separate equal-budget study found that exchanging information across agents could beat independent attempts on split-information tasks. The matched revision below tests whether providing a concrete observed failure adds value beyond giving a second model the same source and caller requirements. [Recursive Collective Intelligence](https://arxiv.org/abs/2611.32606)

## Repairing a passing frontier proposal

Two OpenRouter Sol drafts passed all six archived regression tests and the worker compiler, but scored 10/11 and 3/11 on the public caller examples. We selected those drafts for revision. Eight additional reference-checked examples were frozen before the revision calls and withheld from every prompt. Both drafts came from the same issue. These are targeted compatibility checks, not eight independent repairs.

| Local Qwen interface | First Sol draft, public / withheld | Second Sol draft, public / withheld | Accepted revisions |
| --- | --- | --- | ---: |
| Original Sol | 10/11 · 7/8 | 3/11 · 1/8 | — |
| Regenerate complete source | 10/11 · 7/8 | Missing runtime exports | 0 of 2 |
| Propose literal edits in one turn | 10/11 · 7/8 | 3/11 · 1/8 | 0 of 2 |
| Diagnose in prose, then propose literal edits | **11/11 · 8/8** | 6/11 · 6/8 | **1 of 2** |

The last row contains actual new model-written code. Qwen repaired the handling of a legitimate transcript whose optional usage object was null. Both diagnosis arms preserved the six native tests and worker type-check. The second draft gained three public examples and five withheld examples with zero observed regressions, but still failed five public examples. The frozen acceptance rule retained the original second draft.

Both edit interfaces explicitly told Qwen that null usage is unmetered. The two-turn edit instruction also directed its attention to return fields or null handling. This tests implementation with a targeted hint. Each row includes a matched control. For complete-file generation, providing the failed examples and providing only the contract produced the same scores. For both edit interfaces, providing actual runtime diagnostics and providing just the failing examples also produced the same scores. An independent Qwen attempt from empty source returned declarations with no callable exports. One examples-only diagnosis reached its 400-token limit; its edit completed. The two-turn interface used more inference than one edit. This experiment does not isolate diagnosis from that extra compute. All nineteen new calls ran on the existing local Qwen model.

The published Sol source and accepted Qwen patch reproduce the successful revision. In a disposable checkout at `0b4dc554641781ecf26bc784ec1db371f44b1209`, copy `sol-openrouter.ts.txt` to `worker/openrouter-transcription.ts`. Run the OpenRouter replay above with `openrouter.json` and `openrouter-withheld.json`, apply `diagnosed-null-usage.patch` with `git apply`, and rerun both panels. The six original regressions run with `node --test worker/test/openrouter-transcription.test.mjs`. Optionally pass `--explain` after the cases path for bounded diagnostics on these synthetic examples. The source digests, scores and acceptance decision for all variants are in `revision.json`.
