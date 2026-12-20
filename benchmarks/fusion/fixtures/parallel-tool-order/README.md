# Parallel tool result order

Can a single model match two numeric readings to their original lookups? Each of the 32 pairs contains two independent calls to the same function. The answers refer to real Git objects or IANA time zones. The user questions and tool exchanges are constructed. Each pair was sent in both tool-reply orders on two models, yielding 128 native requests with recorded answers. Half the pairs also reverse the *declaration* order relative to the question.

Run these commands in this directory with Python 3.9 or later. The source check uses the system time zone database and a ClawRouter checkout containing the pinned Git revision.

```sh
python3 replay.py
python3 replay.py --verify-source "$(git rev-parse --show-toplevel)"
python3 -m unittest -v test_replay
python3 replay.py --emit large
```

The last command emits 64 JSONL records containing the exact OpenAI-compatible requests for the larger model. It makes no network calls. The scorer binds the serialized messages and decoding options to each original request SHA-256. It checks both numeric answers. For the ordering control, it joins replies to declarations by ID, presents them in declaration order, then looks up the recorded answer to that exact request. Both arrival orders now share one recorded answer per pair. This estimates a one-call policy using the existing responses.

| Cohort | Model | Original arrival order | Declaration order | Rescues | Harms |
| --- | --- | ---: | ---: | ---: | ---: |
| Git file sizes and July UTC offsets | 79.7B | 23/32 | 32/32 | 9 | 0 |
| Git file sizes and July UTC offsets | 30.5B | 19/32 | 32/32 | 13 | 0 |
| Directory entry counts and January UTC offsets | 79.7B | 22/32 | 32/32 | 10 | 0 |
| Directory entry counts and January UTC offsets | 30.5B | 19/32 | 32/32 | 13 | 0 |

Both Q4_K_M models ran on Ollama 0.40.18. The model digests were `ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074` for Qwen3-Coder-Next 79.7B and `06c1097efce0431c2045fe7b2e5108366e43bee1b4603a7aded8f21689e90bca` for Qwen3-Coder 30.5B.

The OpenAI adapter preserves IDs on the native messages. The Qwen renderer writes each response body inside a generic tool response block. A render-only check on the first pair of each domain gave identical prompt bytes after swapping just the two tool response IDs. Reordering the bodies changed all four prompts. An unchanged request body at the gateway can therefore lose associations before the model reads it. [OpenAI adapter](https://github.com/ollama/ollama/blob/v0.40.18/openai/openai.go#L642) · [Qwen renderer](https://github.com/ollama/ollama/blob/v0.40.18/model/renderers/qwen3coder.go#L173)

To reproduce that check with Ollama 0.40.18 running on loopback and the pinned 79.7B model already installed, run `python3 render_check.py`. It uses the native render-only API on `files-00`, `zones-00`, `dirs-00` and `winter-00`, checks the two byte comparisons for each, and prints the original prompt digest. It makes twelve render requests and generates no completions.

For a fusion comparison on this workload, include the declaration-ordered single-call baseline and report model calls alongside correct answers. The two orders exercise the same underlying question. These grades characterize one renderer and measure neither the frequency of out-of-order arrivals in production nor performance on dependent tool actions. The fixture runs offline and makes no Worker routing changes.
