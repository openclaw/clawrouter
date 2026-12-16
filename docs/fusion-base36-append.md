# Cheap-first append decoding on a separate codec task

This trial moves the [cheap-first repair policy](fusion-graph-test-repair.md) from graph copying to a separate cached library: [go-base36 v0.2.0](https://github.com/multiformats/go-base36/tree/da52c98bb97cfaa321be04030bc97dcee7de63ff).

The task adds `AppendDecode(dst, s)`: preserve the destination prefix, append the decoded bytes, preserve its backing storage when the output fits, leave the entire destination buffer unchanged on invalid input, and allocate nothing when the spare capacity is at least the encoded input length. Existing APIs must keep their behavior. This is an API extension, not a claim that the original library promised append decoding.

Both independent drafts passed the three original test functions and all **19 added groups**, including zero-allocation checks. The cheap draft needed **no repair** and cost an estimated **$0.002322**, versus **$0.016474** for direct Sol: about **86% lower** on this task.

## Frozen comparison

Luna and Sol receive the same original source, module language version and nine public test groups. Both independent drafts are collected before native screening. The cheap draft can receive one additional Luna repair only after a recorded original/public test failure, using only those diagnostics. A missing or unusable artifact receives no retry. Ten hidden groups run after selection and cannot trigger another repair.

Success requires all three original test functions and all 19 added groups. The local cost gate additionally requires both final candidates to pass and the cheap workflow to cost at most half the direct Sol call. Original tests are reported separately from generated groups; several groups contain many inputs.

The task was excluded from 30,565 recorded campaign evidence files before testing. This establishes separation from those recorded inputs, not absence from model pretraining. A prior version-parser candidate failed the exclusion gate and received no model call. Source selection was deliberate, not a random sample of repositories.

## Result

| Candidate | Original test functions | Public groups | Hidden groups | Estimated model cost |
| --- | ---: | ---: | ---: | ---: |
| Cheap-first policy: initial Luna draft | 3/3 | 9/9 | 10/10 | $0.002322 |
| Direct Sol draft | 3/3 | 9/9 | 10/10 | $0.016474 |

Both satisfy the same acceptance gate. The recorded policy skips the repair because visible checks pass; the hidden result then confirms this particular early stop. This demonstrates a cheaper verified path on a separate task, not a capability improvement from combining model outputs.

The trial used two model calls and six target test runs. Total new model spend was **$0.018796**; the strong call is a benchmark control and is not part of the cheap workflow cost. Five earlier target runs qualified the verifier. Native execution, test development and independent review are outside the model-price estimate.

The [result manifest](fusion-base36-results.json) includes the frozen protocol, usage accounting, qualification, test summaries and receipt hashes. The [Luna patch](fusion-base36-cheap.patch) and [Sol patch](fusion-base36-strong.patch) both apply to the same pinned original and reconstruct the recorded artifacts byte-for-byte. Neither patch changes router behavior.

## Verifier qualification

An independent implementation passed the original suite and all public/hidden groups. A wrapper around the existing allocating decoder passed the other public groups and failed the allocation group. This checks that the verifier distinguishes a correct append path from a functionally equivalent allocating wrapper.

The groups include leading zero bytes, mixed case, invalid bytes, partial-write rejection, prefilled storage, insufficient capacity, smaller buffers that still fit decoded output, reuse, and allocation counts. Hidden coverage includes a `math/big` reference over 360 generated valid inputs, long input, and valid strings such as `0x1` where `x` is a base36 digit. Allocation checks use `testing.AllocsPerRun`; they are not an end-to-end latency benchmark.

The first qualification prototype was stopped before native tests or inference after review caught a bad invalid-input expectation and missing buffer-reuse coverage. The corrected fixtures above were frozen and qualified before model calls.

## Reproduce

Retain the upstream [license](fusion-base36-LICENSE.txt), source, module files and original tests. Generate the additional tests:

```sh
node scripts/fusion-base36-append.mjs public > /path/to/go-base36/fusion_append_decode_public_test.go
node scripts/fusion-base36-append.mjs hidden > /path/to/go-base36/fusion_append_decode_hidden_test.go
```

Apply a published candidate patch and run `go test -count=1 -v ./...` in the upstream checkout. The recorded run uses Go 1.27.3 targeting Linux arm64, with the module's Go 1.18 language setting preserved. The published generator uses separate global sink names so the public and hidden files compile together. Both candidates were also rerun successfully with the two generated files and original tests installed together; those two reproduction runs are recorded separately from the frozen comparison. Allocation results can depend on compiler behavior; the public fixtures expose the checks for independent reproduction.

No router default or production deployment changes. This is one selected task with one sample per arm; broader cost or success-rate claims require repetition and more tasks.

A [five-pair replication](fusion-codec-replications.md) did not reproduce reliable cheap-first success: the policy passed 3/5 versus direct Sol's 5/5. The pilot above remains its original single-run observation.
