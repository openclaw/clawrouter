# Prospective four-call repair comparison

The pretty-bytes result in [the pilot](https://github.com/openclaw/clawrouter/pull/2387) came from a retrospectively selected partial repair. This panel fixes the repositories, reference and parent source hashes, tests, prompts, policies and scoring before new inference. It includes three other single-module public packages from the same maintainer. Selection used reproducible parent failures, dependency-light test suites and independently constructed inputs. The modules may have appeared in model training.

| Repair | Parent / fixed upstream cases | Public examples | Count-feedback inputs | Final transfer inputs |
| --- | ---: | ---: | ---: | ---: |
| round-to, inexact decimal scaling | 13 / 16 of 16 | 3 | 78 | 78 |
| indent-string, CRLF with empty-line indentation | 14 / 15 of 15 | 3 | 48 | 48 |
| parse-ms, sub-day parts at large magnitudes | 3 / 5 of 5 | 3 | 48 | 48 |

Each repository gets all three paths: Llama draft then Qwen critique, takeover and final edit; four Qwen calls; four Llama calls. Source is numbered. The initial writer gets a change brief and one worked example. The critic sees the draft, the three public checks' pass count and first failure. The reviser gets that critique and the same draft history. Retain the draft when a third-step patch does not execute or its public score decreases. If no draft edit can be applied, present the original parent and report that fallback. The fourth call receives the selected current file, brief and counts from the three public checks and the feedback panel. It receives no upstream test results or final transfer counts. Record the raw final edit, including invalid and empty submissions.

Each policy has four logical calls per task. Share exact request digests within each stage; at most 33 local requests for nine paths. Pin Q4_K_M Llama 3.3 70B and Qwen3-Coder-Next, quantization digests, seed 37, temperature zero, 8,192 context, and caps of 768 generated tokens per edit and 240 per critique. Record logical and distinct token use. No new weights, paid inference or redraws.

The primary outcome is the number of complete raw fourth-step fixes: every public, feedback and transfer input, and every upstream case must pass. Report named upstream and transfer counts separately and score all registered tasks. A replicated advantage requires at least two repositories solved exclusively by mixed over both single-family paths and more total solves than the better single-family policy. Three related modules provide directional evidence only.

A secondary caller-side guard is frozen separately: accept the fourth edit only if it executes and preserves every previously passing public and feedback input on the file presented to the fourth call. Otherwise return that presented file. Report fallback decisions, gains/losses against raw fourth edits, and the guarded scores on untouched upstream/transfer checks. This guard gets no extra model calls or upstream/transfer labels.

The two Node suites use their original test files. For parse-ms only the AVA import changes; the same test bodies run with strict equality, deep equality and exception assertions in Deno. Hashes identify all nine source artifacts. The private native journals retain exact responses; the public report contains normalized edits and request digests.
