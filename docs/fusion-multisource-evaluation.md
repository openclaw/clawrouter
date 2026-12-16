# Fusion across cached source tasks

Edit union matched whole-answer selection at **7/8 sources**. Preferring the stronger passing base also scored 7/8. Neither policy added a success. A separate generator-repair test matched the stronger model at 3/3, again with no incremental gain.

[Machine-readable results](fusion-multisource-results.json) include source identities, model charges and receipt hashes. Raw responses and private source capsules are omitted; these hashes do not make the report a standalone reproduction package.

## Eight-source replay

The source set was frozen before this replay evaluated candidates: three tasks from each of two completed cohorts, plus one Kong task and one semaphore task. Selection used completed-audit availability, not pass/fail labels. The responses were already available from earlier research, so this is a retrospective operator study, not fresh model replication.

Each task retains the initial Luna and Terra response. Repairs and third-arm responses were excluded by the fixed protocol. Both whole-answer policies choose among public-passing candidates: one prefers the cheaper candidate; the other prefers the Terra candidate. Published edit union prefers the cheaper passing base, then tries nonoverlapping donor edits. The experimental control changes only base priority to prefer Terra. All policies use the same candidate pair and public tests.

Every reference passed the current native runner before candidate evaluation. Preservation checks retained 490 original named test/example entry points across the selected fixtures, plus their original functions, setup, package declarations and import bindings. All eight selections were saved before any candidate hidden grading. The published operator came from commit `29065ed07823c948e89a63c6e1a823f4673abf37`; the stronger-base variant is experimental.

| Source | Cheapest whole | Strongest whole | Published union | Strong-base union | Prior pair charge |
| --- | --- | --- | --- | --- | ---: |
| [lucasb-eyer/go-colorful](https://github.com/lucasb-eyer/go-colorful/commit/315b48282c63bac7b48ba128d0c87b7f827b2285) | Pass | Pass | Pass | Pass | $0.007734 |
| [go-jose/go-jose](https://github.com/go-jose/go-jose/commit/b10771e937ddcce419e30fc0c2b9e38464a333d0) | Pass | Pass | Pass | Pass | $0.006260 |
| [googleapis/google-cloud-go](https://github.com/googleapis/google-cloud-go/commit/8fe9ce5f2c48535e8a7d4c7145c53dd56b8037e0) | Pass | Pass | Pass | Pass | $0.004502 |
| [jackc/pgx](https://github.com/jackc/pgx/commit/1e38d71d74e94fd3b35cbe5b3415109a870d5b91) | Pass | Pass | Pass | Pass | $0.006409 |
| [slack-go/slack](https://github.com/slack-go/slack/commit/87465ce41c12245ce2de639ad9cfe5fd827bf6a6) | Pass | Pass | Pass | Pass | $0.006626 |
| [protocolbuffers/protobuf-go](https://github.com/protocolbuffers/protobuf-go/commit/cdd4c5f7406e82462949c7a65defa9f3029c162d) | Pass | Pass | Pass | Pass | $0.006894 |
| [alecthomas/kong](https://github.com/alecthomas/kong/commit/0678fd30af8be8bae6dc9f9c6f143cc549450be2) | Fail | Fail | Fail | Fail | $0.041006 |
| [golang.org/x/sync](https://github.com/golang/sync/commit/1eb64d4bc0cde6da1bb8ebc7f178bb577508e5d0) | Pass | Pass | Pass | Pass | $0.006031 |

Both union policies accepted donor edits on three sources, so the experiment exercised actual composition. Every policy failed the same Kong case after passing public verification. There were zero incremental wins and zero additional losses against either whole-answer policy. Changing base priority did not improve the result.

The 16 existing calls cost $0.085462 in total. This replay made zero model calls, incurred zero new model charges and ran 45 native checks, shared by exact task/candidate/suite identity across policies. The policies share the same 16-response pool; their attributed costs must not be added together. Native verification time and retrospective replay time do not establish serving latency.

## Generator-repair replication

A separate public [HTTPSnoop repair](https://github.com/felixge/httpsnoop/commit/0fc9006be0bfd68ee14bc3db0d58f7c7241892e0) restores hook behavior for optional writer interfaces. Models edit the generator; a network-disabled sandbox regenerates the implementation before native tests run. Parent and reference generation reproduce their recorded implementation and generated tests byte-for-byte.

| Policy | Full-suite successes | Generation charge |
| --- | ---: | ---: |
| Luna alone | 2/3 | $0.002891 |
| Sol alone | 3/3 | $0.052274 |
| Cheapest public-passing whole answer | 3/3 | $0.055165 |
| Published edit union | 3/3 | $0.055165 |
| Experimental strong-base union | 3/3 | $0.055165 |

Six physical calls cost $0.055165. One unusable Luna generation was retained as a failure. The evaluation used 20 generator executions and 15 native checks. The original six tests were retained; full grading ran eight top-level tests. All three pair selections preceded hidden grading. A separately predeclared stronger-base control reused 16 exact measurements and made no additional model, generator or native calls. These are three samples of one source, not three independent bugs.

## Small-model cross-critique

A further development experiment used the same eight sources. Both arms asked Luna to review the same incumbent files from strongest-public-passing whole-answer selection, with the original source and public test prompt. When both original models produced identical files, the first recorded matching candidate supplied the provenance label; this occurred on two sources. Self-critique saw the incumbent patch alone. Paired critique also saw the other candidate's patch. The critic model, reasoning effort and output limit matched; arm order alternated by source. No hidden tests, hidden failures or full-suite outcomes entered either prompt.

A new repair replaced its incumbent only after passing public tests; otherwise the policy retained the incumbent. All 16 choices were saved before hidden grading. Every response yielded a valid, public-passing repair, but both policies still failed the same Kong case. Neither added a win or loss against the incumbent. The development criterion of at least one paired-only win without additional losses was not met.

| Policy | Full-suite successes | New critic charge | Attributed generation total |
| --- | ---: | ---: | ---: |
| Existing pooled selection | 7/8 | $0 | $0.085462 |
| Self-critique | 7/8 | $0.011996 | $0.097458 |
| Paired critique | 7/8 | $0.011727 | $0.097189 |

The 16 new calls cost $0.023723 in total; the frozen maximum reservation was $0.109033. Evaluation used 26 native checks with identical candidates deduplicated by task and suite. Each attributed total includes the same already-paid pool used to obtain the incumbent. These totals overlap and must not be summed as physical spend. The paired arm's $0.000269 smaller critic charge in this single matched sample does not establish a pricing advantage.

This is a retrospective test of additional candidate context, not a fresh-source replication. It provides no evidence that another critique pass improves this pool. Further work should use independently frozen sources and stronger verification instead of repeatedly revising these eight tasks.

All models in these experiments are from OpenAI. These results do not test
cross-family review, such as [GitHub's Rubber Duck](https://github.blog/ai-and-ml/github-copilot/github-copilot-cli-combines-model-families-for-a-second-opinion/),
which pairs a Claude orchestrator with a GPT reviewer at selected checkpoints.
That approach also targets planning and test coverage, beyond revising a finished patch.

## Consequence

These results do not justify enabling edit union by default or presenting it as stronger than whole-answer selection. Public-test success was insufficient on one source, and the extra composition step did not repair that failure. The next development work should test stronger verification and deliberately complementary candidates on separately frozen tasks, while retaining whole-answer and cheap-model controls.

The released helper remains opt-in. This report changes no Worker routing or deployment behavior. The small fixed sample, earlier exposure of the cached tasks, and incomplete test oracles limit generalization. It provides no training-data novelty claim or production-quality guarantee.

## Planning follow-up

An [independent five-file YAML planning trial](fusion-planning-evaluation.md) also missed its development criterion: stronger planning with a cheap implementer scored 2/3 and cost more than the direct stronger model, which scored 3/3.
