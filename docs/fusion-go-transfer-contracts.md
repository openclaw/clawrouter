# Regression fixtures for two Go repair tasks

`scripts/fusion-go-transfer-contracts.mjs` emits deterministic Go test fixtures for two cached-source repair tasks:

| Task | Pinned source | Public cases | Disjoint hidden cases |
| --- | --- | ---: | ---: |
| Unicode environment expansion | [go-shellwords v1.0.12](https://github.com/mattn/go-shellwords/tree/973b9d5391598d4ee601db46fa32f6e186a356ac) | 4 | 69 |
| Large numeric prerelease identifiers | [go-semver v0.3.1](https://github.com/coreos/go-semver/tree/c16f28124668daf02b2a32a431dec2f183977ffc) | 3 | 464 |

These are task-specific correctness checks for the fusion research workflow. They do not measure model quality by themselves or change router behavior. “Hidden” names a split withheld from candidate generation in a prospective experiment; the published generator is public and cannot provide a new unseen evaluation for models that receive it.

The shellwords cases set `ParseEnv`, disable command substitution, and use an explicit environment lookup callback. They exercise multibyte prefixes, Unicode variable names, braced/plain expansion and double quotes. They do not invoke a shell or read the machine's environment.

The SemVer cases exercise numeric identifiers beyond machine integer limits, numeric-versus-text precedence, equal identifiers, `rc.` prefixes and ignored build metadata. The expected comparison uses JavaScript `BigInt`; each generated Go test independently checks the expected result with `math/big`. The ordering follows [SemVer 2.0.0 precedence rule 11](https://semver.org/spec/v2.0.0.html#spec-item-11).

## Generate and run

Start from the pinned upstream source and preserve its license and original tests. Run the original suite first. For shellwords, keep `_example/pipe.go` and use a runtime with a real Go command: the original tests invoke `go version`, `go env` and the example directory.

From this repository, generate one split at a time into the upstream checkout:

```sh
node scripts/fusion-go-transfer-contracts.mjs shellwords public > /path/to/go-shellwords/fusion_contract_test.go
node scripts/fusion-go-transfer-contracts.mjs semver public > /path/to/go-semver/semver/fusion_contract_test.go
```

Run `go test -count=1 -v ./...` in each upstream checkout. To evaluate the hidden split after candidate generation, replace the same fixture file using `hidden` instead of `public`. Run splits separately: both SemVer fixtures declare the same independent reference helper. Keep original tests in both runs.

Every generated test emits one `FUSION_BATCH_CONTRACT` JSON row containing the task, split, case count, mismatch count and actual/expected answer hashes. A pass requires zero mismatches and equal hashes. The module also exports `batchContractMetrics` to validate these fields against the expected split and a native test receipt.

The shellwords matrix is finite; it is not a complete shell grammar. The SemVer matrix covers valid prerelease identifiers and fixed core version `1.2.3`; it is not a parser conformance suite. Passing either fixture does not establish latency, scaling, generalization, or production readiness.
