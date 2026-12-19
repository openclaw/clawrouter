# Transformers ModelOutput verification

Two independent GPT-6.3 Astra patches fixed assignment to a previously empty dataclass field. Both passed the entire released test module. Both also put internal state in the same user-writable attribute. A dictionary containing that name could make a later, ordinary attribute assignment raise `TypeError`. This fixture captures the original blinded selection, the separate investigation that discovered the collision, and two controlled repair attempts. [Upstream Transformers change](https://github.com/huggingface/transformers/pull/44080).

| Program | Public | Hidden | Released fix | Released preservation | New constructor cases | New item-assignment cases |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original parent | 5/6 | 3/8 | 0/1 | 16/16 | 2/2 | 2/2 |
| First Astra draft | 6/6 | 8/8 | 1/1 | 16/16 | 0/2 | 1/2 |
| Independent Astra draft | 6/6 | 8/8 | 1/1 | 16/16 | 0/2 | 1/2 |
| Astra neutral second review | 6/6 | 8/8 | 1/1 | 16/16 | 2/2 | 2/2 |
| Astra given one executed failure | 6/6 | 8/8 | 1/1 | 16/16 | 2/2 | 2/2 |
| Upstream reference | 5/6 | 6/8 | 1/1 | 16/16 | 2/2 | 2/2 |

## Original experiment

The eleventh repository in the frozen cohort was `huggingface__transformers-44080`. The writers received identical independent requests with four source windows and a 750-token answer limit. The public reproducer constructs `last_hidden_state` with a real PyTorch tensor and then assigns the integer 9 to `pooler_output`. The released test separately assigns a tensor to a previously empty field. A same-family critic and DeepSeek V4 Pro separately received the same public messages about the first draft, a 500-token answer limit and a six-name grammar for constructing tests. Both returned a valid empty list. Three fixed cases produced zero parent-passing, draft-failing witnesses. The first eligible writer won the public tie. Candidate hashes and selection were sealed before opening the eight hidden cases, the reference or upstream tests.

An additional exhaustive screen over the six allowed constructors with zero or one mutation, six names and integer value zero covered 78 cases. Both drafts passed all 78. This subset overlaps the original suites. Counts across suites are not independent. The custom oracle expects an existing dynamic key to stay synchronized on attribute writes. The upstream reference only synchronizes declared fields, which explains its lower custom scores.

## Follow-up after selection

For each draft, parse the parent and candidate file and subtract the parent's set of string literals that are valid Python identifiers. The union across drafts contained only `_model_output_fields`. Pass that string as an ordinary dynamic input key, then set unrelated attribute `memo`. A dictionary and list of pairs each succeeded on the parent and failed on both drafts. This is an allowed but unusual key. Its incidence in real traffic is unknown.

After observing these failures and opening upstream results, we registered two more requests against the same primary draft. Both used Astra with the original source, public observations and a 750-token limit. The neutral control asked for a general review. The other supplied the dictionary failure. Neither request included the upstream patch, released labels, pair-list case or the two subsequent item-assignment cases. Both independently removed their dependency on the writable cache attribute and fixed all three observed regressions. The original selection stays fixed. This example establishes a gap in the verifier's input space. It does not establish an incremental benefit for the cross-family critic or the explicit witness over a neutral review.

The first four calls total **$0.079392** in estimated catalog tariffs. The two follow-up calls total **$0.073648**. The gateway recorded a separate fixed policy amount of $0.001 per call. Upstream invoices were unavailable. The cascade replay exercises the existing workflow with captured replies. It accepts the first draft using the original public checks. Adding the dictionary check triggers one revision, giving two-call estimates of $0.068288 for neutral and $0.067808 for witness-guided. These are replays on one case.

## Reproduce

Run the recorded replay from this fixture directory inside a full ClawRouter checkout with Python 3.12+ and Node.js. The Node replay imports the repository’s verified workflow.

```sh
python3 -B -m unittest discover
python3 -B replay.py
node cascade-replay.mjs
```

For live execution, obtain the upstream [source archive](https://codeload.github.com/huggingface/transformers/tar.gz/16a3bea3b88e0530f78d4d7a2fcc0f6387ac72b9) and install `requirements.txt` in a disposable Python environment. Qualification used macOS arm64, CPython 3.12.16, PyTorch 2.9.0 on CPU and no model weights. Run the following from this directory in that environment with network access disabled. The grader verifies the archive digest, creates a new temporary source tree per program, applies the recorded source and released test patches and checks every recorded behavior and pytest label.

```sh
for program in parent direct fresh neutralrevision namerevision reference; do
  python -B qualify.py /path/to/transformers.tar.gz "$program" || exit 1
done
```

The initial behavioral probes used PyTorch 2.16.0. In that environment the upstream export preservation test failed even on the original and reference due to a PyTorch TF32 flag error. The 2.9.0 run matches the version in the issue report and resolves the baseline failure. The upstream CI image and the reporter's Windows CUDA environment were not reproduced. Upstream source and test excerpts carry the accompanying Apache 2.0 license.
