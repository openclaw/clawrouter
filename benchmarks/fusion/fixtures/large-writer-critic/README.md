# Who should revise a failed patch?

This study gives two local models the same four upstream maintenance requests. It asks whether a second model helps by reviewing a patch or by taking over the edit. Each model drafts once per repository. Eight task/writer pairs share four distinct tasks.

The two installed Q4_K_M models are Llama 3.3 70B and Qwen3-Coder-Next. Qwen has about 80B total parameters and activates about 3B per token. The latter is a sparse model, so the two sizes represent different inference workloads. [Qwen model card](https://huggingface.co/Qwen/Qwen3-Coder-Next)

The pinned parent files and fixed revisions cover unit rounding in pretty-bytes, Unicode casing in camelcase, exponent suffixes in d3-format and negative durations in ms. An unchanged parent passes 114 of 154 held inputs. Every reference passes its full set. The corpus is intentionally small and public. Training exposure is unknown.

## What each model sees

GitHub's HydraFusion critique pattern returns the review to the original writer. The peer-takeover arm tests that specific choice. A separate architect/editor design hands a proposed solution to another model for transcription into edits. This study starts both continuations from an actual submitted patch. [GitHub HydraFusion](https://github.blog/ai-and-ml/github-copilot/project-hydrafusion-frontier-quality-via-multi-model-orchestration/) · [Aider architect/editor](https://aider.chat/2024/09/26/architect.html)

The first request contains the numbered parent file, a repair brief and one worked example. The runner applies up to eight nonoverlapping line edits simultaneously against that parent. Three public checks run on the resulting function. Review and revision prompts include the public count and the first mismatch, when available. The 154 held inputs, reference edits and upstream test suite stay outside the conversation.

Each root draft has four possible continuations. The writer either revises from public evidence alone, revises after its own family's critique, or revises after the other family's critique. In the fourth arm the other family also writes the revision. Both cross-family arms receive the same draft, public verdict and critique. Each three-call arm has the same caps. A revision is accepted when it executes and passes at least as many public checks as its draft. The raw score and the selected score are both recorded. A fully solved block must pass every public and held check for its task.

The outputs use temperature zero, seed 37, an 8,192-token context and generation caps of 768 tokens per edit and 240 per review. Ollama model digests and stop reasons are in the report. Requests are grouped by model and stage. Per-arm token counts and service times include shared reads once per logical use. They do not measure isolated end-to-end or billed cached latency.

## Reproduction

Run in this directory with Python 3.11+ and Deno. The public regrade fetches the pinned inputs with size and SHA-256 checks. It reconstructs every submitted edit, every acceptance decision and each arm's usage. It also runs the untouched 34-test upstream camelcase suite in Deno's Node compatibility layer. The other three repositories are covered by the differential checks only.

```sh
python3 -B verify.py --fetch "$cache" | diff - upstream-results.json
python3 -B -m unittest -q
```

The native journals hold the model messages locally. Their content hashes identify the acquisitions. The published report includes normalized edits, requests' digests, timing coverage and token counts. With the sealed original and supplemental journals, replay the recorded experiment without inference. The report records the Deno build string, so compare on that build for a byte-for-byte native replay.

```sh
python3 -B correction.py replay "$cache" | diff - results.json
```

For a fresh run in an empty cache with the pinned local models installed, run `study.py fetch` then `study.py acquire`, each with the cache as its argument. Each acquisition freezes its evaluator at startup. The correction path is specific to the historical acquisition described below.
[Upstream cross-check and follow-up on the apparent pretty-bytes repair](UPSTREAM-LOCALE.md)

## Results

| Policy | Solved / 8 | Held inputs passed / 308 | Raw patches executed / 8 | Logical calls | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct draft | 0 | 29 | 1 | 8 | 14,034 | 2,461 |
| Public evidence, same writer | 0 | 35 | 1 | 16 | 31,394 | 5,046 |
| Same-family critic, same writer | 0 | 52 | 2 | 24 | 49,331 | 6,025 |
| Other-family critic, same writer | 0 | 29 | 1 | 24 | 49,251 | 5,612 |
| Same other-family critique, other writer | 1 | 98 | 4 | 24 | 49,231 | 6,079 |

The 308 held checks count the same 154 inputs once per root. Eight blocks provide four distinct repositories. The upstream camelcase parent passes 33/34 tests and the fixed code passes 34/34.

| Repository | Initial writer | Fully solved policies |
| --- | --- | --- |
| bytes | qwen3-coder-next | None |
| bytes | llama3.3 | Same other-family critique, other writer |
| camel | qwen3-coder-next | None |
| camel | llama3.3 | None |
| trim | qwen3-coder-next | None |
| trim | llama3.3 | None |
| ms | qwen3-coder-next | None |
| ms | llama3.3 | None |

Qwen taking over the Llama pretty-bytes draft produced the only complete repair. Keeping Llama with the identical critique failed that block. The single-repository win misses the prespecified two-repository threshold. On the broader behavior score, even the takeover policy passed only 98/308 checks. Returning the unedited parents would pass 228/308 and solve zero tasks. No selected camelcase patch completed its upstream suite. Stronger routing defaults are unsupported on this panel.

## Acquisition correction

The original 56 local requests are preserved by checksum. One Qwen pretty-bytes draft received a non-executable public verdict during acquisition. Regrading its same edit gives 1/3. The other seven blocks match the corrected protocol byte for byte. The corrected study reused matching request digests and made 6 supplemental calls on the single affected draft (62 actual requests across both journals, $0 new paid inference). The as-sent comparison is recorded under the as_sent key in results.json.

[When can a draft skip its critic?](ADMISSION.md)

[Testing native parser feedback on failed drafts](PARSER.md)
