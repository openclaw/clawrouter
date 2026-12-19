# Optional fields after a BERT forward pass

Two reviews of the same Transformers patch tied on every registered test, including three regressions found after the initial selection. A later check on a real BERT output distinguishes the resulting patches. The neutral second review restores access to a newly populated field but leaves its previous tensor visible through the dictionary and tuple after the caller clears it. The revision given an earlier, different failing input retains the first draft's correct clearing behavior. [Initial study and patch artifacts](https://github.com/openclaw/clawrouter/pull/2145).

Transformers documents that dictionary and tuple views omit attributes with a `None` value. The upstream fix targets adding a newly populated field. We applied the documented view invariant to the reverse transition after reading the candidate patches. The matrix is a retrospective diagnostic on one issue. The two configurations exercise the same clearing mechanism. [Pinned output documentation](https://github.com/huggingface/transformers/blob/16a3bea3b88e0530f78d4d7a2fcc0f6387ac72b9/docs/source/en/main_classes/output.md#model-outputs) · [Upstream change](https://github.com/huggingface/transformers/pull/44080).

| Program | Add pooled representation after forward | Populate, clear, restore |
| --- | ---: | ---: |
| Original parent | 0/3 lengths | 0/2 configurations |
| First Astra draft | 3/3 | 2/2 |
| Fresh Astra draft | 3/3 | 2/2 |
| Astra neutral review | 3/3 | 0/2 |
| Astra review given the dictionary failure | 3/3 | 2/2 |
| Upstream reference | 3/3 | 0/2 |

The original drafts both failed the separate dynamic-input regression in the initial study. Of the four generated patches, only the revision given that failure satisfies both sets of checks. Both published repair requests were already complete when the BERT check was designed. These outcomes distinguish artifacts but do not estimate the average effect of supplying a witness.

The workload constructs a seeded one-layer BERT with 16 hidden dimensions and two attention heads on CPU. It runs actual forward passes on batches of two at lengths 1, 8 and 32. On unpooled outputs the caller sets `pooler_output` to the first-token representation. At length 8 it also clears and restores the field on outputs produced with and without a pooling layer. The probe checks attribute, mapping, index and tuple views. All six programs produced identical hidden-state bytes at each matched configuration on the test host. No pretrained weights or inference API calls are required.

## Reproduce

Use CPython 3.12 and the [companion requirements](https://github.com/openclaw/clawrouter/blob/f199bd0b3df87db1f040fbadd7231356abf9b0aa/benchmarks/fusion/fixtures/swe-rebench-transformers-output/requirements.txt) in a disposable environment. The original run used PyTorch 2.9.0 on macOS ARM. Supply the [pinned Transformers archive](https://codeload.github.com/huggingface/transformers/tar.gz/16a3bea3b88e0530f78d4d7a2fcc0f6387ac72b9). Save the [captured patch set](https://github.com/openclaw/clawrouter/blob/f199bd0b3df87db1f040fbadd7231356abf9b0aa/benchmarks/fusion/fixtures/swe-rebench-transformers-output/patches.json) alongside the archive. From this fixture directory, run the following with networking disabled.

```sh
python -B -m unittest discover
python -B forward.py /path/to/transformers.tar.gz --patches /path/to/patches.json
```

The runner verifies the archive and patch-set digests, uses a temporary source tree and runs each program in a fresh Python child. When the companion fixture is present in the same checkout, the runner also resolves its patch set by default. Numerical equality is checked across programs within the run. A different machine need not reproduce identical floating-point bytes from the original host.
