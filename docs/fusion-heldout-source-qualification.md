# Cached-source qualification for Fusion

The diagnostic repair workflow has a development-set cost gain, but that result does not establish transfer to new repositories. This follow-up qualifies cached source material and one additional regression before making further model calls.

No inference was run for this qualification. It used existing source archives and the existing isolated runtime. Two checksum-metadata requests transferred 7,292 bytes; no source archives or model artifacts were downloaded.

## Source exclusion

The local inventory contained 97 unique tasks from 11 source databases. Fifty were already recorded as exposed. The remaining 47 required content checks; task-name absence alone did not qualify them.

The exclusion check used a frozen inventory of 31,504 recorded campaign evidence files, including 203 legacy cohorts. It checked canonical repository/module identities and 32-token production-source windows. Short production files were retained in the source projection. This establishes exclusion from the recorded inputs covered by that inventory. It does not establish absence from pretraining, unrecorded conversations, or all semantically related examples.

The following cached candidates passed this recorded-input check:

| Candidate | Source | Runtime outcome |
| --- | --- | --- |
| xstrings | `github.com/huandu/xstrings` v1.5.0 | Unmodified original suite: 28/28 tests passed. No repair task defined. |
| go-querystring | `github.com/google/go-querystring` v1.2.0 | Exact runtime dependency closure unavailable. |
| ANSI parameter limit | `github.com/charmbracelet/x/ansi` v0.11.9 → v0.11.10 | Real release regression identified; exact cached dependency closure unavailable. |
| Vary header parsing | `jshttp/vary` commit `1470cb1e54c11502bf32eab65f74e6c3833382d7` | Historical test dependencies unavailable. |
| Media-type whitespace | `jshttp/media-typer` commit `cad1a541187f40aafb62ca52935c5e27a34dc8d0` | Historical test dependencies unavailable. |
| Emitter listener removal | `component/emitter` commit `050ad8ea193eae2c84e1a65aed35c00ed2e9bae7` | Explicitly adapted suite qualified below. |

Go archives were checked against module checksums. Recorded Git origin metadata was retained; it is not independent Git-tree verification. Two other Go candidates were excluded from the initial cache-only cohort because the cached checksum records were missing.

## Emitter regression

The broken parent is `591f069f0122c39d02d3cd0be376d6aa33a0bfdf`. During an emission, one listener removes another listener. The current emission must still invoke the listener present when that emission began. The upstream repair snapshots the callback array before iterating it.

The historical `should` dependency was absent. Instead of claiming the original dependency environment was reproduced, this qualification explicitly translated the suite's nine assertions to Node's strict assertions:

- Literal arrays containing primitive values use `deepStrictEqual`.
- Boolean assertions use `strictEqual`.
- Unsupported assertion shapes are rejected; no assertion is dropped.

All eight original test cases run through Node's test bindings. One unchanged, non-regression preservation case was withheld by a fixed hash ordering. The regression remains visible. The reference and parent use the same adapted tests and isolated runtime.

| Revision | Full suite | Public subset |
| --- | --- | --- |
| Upstream repair | 8/8 pass | 7/7 pass |
| Broken parent | 7/8 pass | 6/7 pass |

The parent fails the listener-removal regression in both suites. Four native runs completed, with no skipped tests. A preceding attempt stopped before execution because the private external-runtime adapter rejected a root-level `index.js` even though the existing replacement policy allowed it. That mismatch was corrected locally before these four runs; the failed attempt did not make model calls or execute tests.

Evidence digests:

- Qualification protocol: `f74a73c7039cf94cabd7c0d2f7aa03a5c8c5edd7906e5a161799242d19ac7a0d`
- Qualification result: `dac7b21da8c0ed19b132394aa53a8d6bddd5cdbe52c03c9960cd84262cf9a8f8`
- JavaScript source-exclusion result: `83c39ab72f2bee0c870706e290586d0d63568c5eb0110ac7ee388d2d3d75507c`

These digests identify local evidence; this report does not publish the full execution receipts or claim that the digests independently reproduce them.

## What this supports

The emitter case is a usable, explicitly adapted regression for a prospective workflow comparison. It is not yet a model benchmark, a Fusion gain, or production qualification. The xstrings result establishes runtime feasibility only. Missing dependency closures remain unresolved rather than being silently substituted.

The next comparison must freeze the published workflow revision, provider adapters, model efforts, paired controls, cost accounting and acceptance gate before generation. Report quality, charged and normalized cost, and actual route latency. Keep the hidden preservation case out of model feedback and keep default gateway behavior unchanged.
