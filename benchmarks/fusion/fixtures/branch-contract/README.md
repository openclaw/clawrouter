# Branch-lookup probe qualification

This fixture targets `cli/cli` at commit
`1886fb46aba416e01e5b6ab43fc8e744342d8fb1`. It is known-case development,
not a fresh benchmark or a fusion-quality result.

`probe_test.go.txt` checks the real `api.FindRepoBranchID` function through
mocked HTTP. It requires an error for a specified missing branch and preserves
successful lookup, default fallback and query-error propagation. Error text is
not asserted. The fixture neither reads upstream acceptance tests nor calls a
model.

Use a separate disposable checkout of that exact CLI revision for each control.
Copy `probe_test.go.txt` to
`pkg/cmd/issue/develop/fusion_branch_contract_test.go`. For the original control,
make no production-source changes. For each other control, apply its named patch
with `git apply --unidiff-zero` to the exact original revision. These compact
patches intentionally omit context. Then run from the CLI checkout:

```sh
go test -json -count=1 -vet=off -run '^TestFusionBranchContract$' ./pkg/cmd/issue/develop
```

Dependencies must already be available for an offline run. The recorded runs
used Go 1.23.5 on Linux arm64, a frozen module cache, two CPUs, a 2 GiB memory
limit and disabled network access. Each run used an isolated writable build
cache. Source, toolchain and module inventories were unchanged after execution;
all five containers and disposable source copies were removed.

| Source control | Expected failing leaf tests |
| --- | --- |
| Original, no patch | `specified_missing` |
| `positive.patch` | None |
| `reject-default.patch` | `default_unspecified` |
| `ignore-explicit.patch` | `specified_existing`, `specified_missing` |
| `swallow-query-error.patch` | `query_error` |

The positive repair and mutants are hand-authored controls. The author had
already inspected this known case; this is not a blinded experiment. They
qualify this small probe, not complete API compatibility.
The original regression suite and final upstream acceptance suite remain
separate gates. Native wall time and outcome hashes are in the
[machine report](../../native-prospective-report.json); local execution has no
assigned dollar price. No model calls or downloads were needed for qualification.
