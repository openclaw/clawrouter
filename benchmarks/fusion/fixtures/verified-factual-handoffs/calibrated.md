# Learn when to call a second factual model

The fixed Qwen result set a harder baseline for peer selection. Predeclare three families from the same pinned archive, Qwen3-235B-A22B-Instruct-2507, DeepSeek-V3.1-Terminus and GLM-4.6. Use only their raw answers at decision time. Split by question, fit confidence estimates, choose a routing policy, then score held-out questions.

Use the original OpenAI SimpleQA CSV. Exclude the entire Google SimpleQA Verified set by original row index and normalized question, reserve the earlier subset-500 questions, and require unique aligned records, unchanged keys and identical prompts. Retain collection failures and charge their recorded usage. Use the original Art, Sports, Music, Geography, History, TV shows and Video games topics. Partition by the unsigned big-endian SHA-256 of the normalized question modulo ten. Buckets 0–5 fit the model, 6–7 select the policy and 8–9 test it. Separately report the eligible Google Verified questions across all topics. These already-studied topics are a transport check.

Take the fixed model with the most correct fit answers as the lead (lower source price breaks ties). Estimate correctness for each model's absent, overtly abstaining, 1–4, 5–12, 13–32, 33–80 and longer response-length groups. Use Unicode word counts and 12 prior observations at the model's fit-wide success rate per group. Set missing response confidence to zero. Enumerate thresholds at the fitted lead group scores. Below or at the threshold ask the selected peer, then deliver whichever response has higher fitted confidence, preserving the lead on ties. Include the fixed lead. Choose the policy giving the most correct selection answers while asking a peer on at most 25%, breaking ties by lower source cost and then fewer calls. Freeze the winner for both transfers. Report the realized request rate, including any drift above 25%.

Compare all workers individually, taking the peer without examining its confidence on exactly the same requests, and selecting the same number of requests by a separate question hash before applying the same confidence comparison. Measure paired rescues and losses and count all acquired tokens and prices. The primary outcome is correct answers over all eligible cases. Report comparison with the strongest observed fixed model on each split. No model weights or new inference are required. [OpenAI SimpleQA](https://github.com/openai/simple-evals) · [Google SimpleQA Verified](https://arxiv.org/abs/2509.07968) · [LLMRouterBench](https://aclanthology.org/2026.findings-acl.1881/)

## Outcome

| Split | Cases | Qwen3-235B | DeepSeek-V3.1-Terminus | GLM-4.6 | Selected cascade |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fit | 901 | 462 | 241 | 248 | 462 |
| Select | 300 | 151 | 71 | 65 | 151 |
| Untouched original test | 319 | **170** | 78 | 81 | **170** |
| Earlier verified topics | 709 | **399** | 158 | 174 | **399** |

On the selection split the fixed lead won the declared comparison. It carried through unchanged, using 319 Qwen requests and $0.01404 at source prices on the untouched test. Its two controls therefore coincide. Qwen cost less than either fixed peer. GLM nevertheless had 22 correct answers on Qwen misses and DeepSeek had 20 on the test; substituting either indiscriminately would also lose 111 or 112 correct Qwen answers, respectively. The 22 and 20 may overlap.

The model's fitted confidence on Qwen answers over 80 words was 31.6%. The best GLM length group reached 31.4% and the best DeepSeek group reached 28.2%. Response length alone supplied little basis to identify the exceptions. These estimates are specific to the captured prompts, models and data. No user-facing router qualified.

Run `python3 calibrated.py /path/to/pinned-cache` and `python3 -m unittest discover` from this directory with Python 3.11+. Add OpenAI's [original CSV](https://openaipublic.blob.core.windows.net/simple-evals/simple_qa_test_set.csv) as `simple_qa_test_set.csv` alongside the two [existing pinned files](README.md). [Reproducible metrics, learned confidences, costs and paired counts](calibrated-results.json)
