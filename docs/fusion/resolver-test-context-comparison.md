# Giving a repair model the failing resolver test

On `grpc__grpc-go-3119`, a small Luna model repaired its saved draft after
receiving the source of the public regression test. It removed an empty child
resolver update that could request another resolution even while fallback
backends were usable. The candidate passed all 23 original tests, 10 public
events and 24 official affected-package checks. A separate source reviewer
examined the edit before official grading and accepted the removal of the
empty child update. The automated grading receipts cover test outcomes.

## What the comparisons measure

The saved Luna draft cost 3,245 micro-USD. It passed the 23 original tests
and nine of ten public events. Each repair started from the same draft and
received the same failing assertion. The test-source arms also received the
complete 14,680-byte public Go test as read-only context. Each arm made one
call with a 4,096-token output allowance. Fresh solves started from the two
original editable files. The repair arms started from the draft's two files.

| Model and starting point | Public test source | New cost (micro-USD) | Cost including draft | Original + public | Official |
| --- | --- | ---: | ---: | --- | --- |
| Sol, original | No | 49,551 | 49,551 | 33/33 | 24/24 |
| Luna, Luna draft | No | 2,296 | 5,541 | 32/33 | — |
| Mistral Small, Luna draft | No | 2,973 | 6,218 | 32/33 | — |
| Luna, Luna draft | Yes | 2,616 | 5,861 | 33/33 | 24/24 |
| Luna, original | Yes | 4,317 | 4,317 | Edit rejected | — |
| Mistral Small, original | Yes | 4,221 | 4,221 | 27/33 | — |
| Mistral Small, Luna draft | Yes | 3,632 | 6,877 | 32/33 | — |

The fresh Luna solve returned six anchored edits. Five searches occurred
exactly once in their declared original files. The fourth search had zero
matches. The runner rejected the whole patch before compilation. The dash
indicates a candidate that did not qualify for official grading.

The fresh Mistral candidate passed the 23 original tests and four public
events. Source review found that a withdrawn balancer could keep routing
traffic. Starting from the Luna draft preserved nine passing public events,
but the Mistral repair still triggered an outer resolver refresh. Its only
edit repeated a backend address assignment already present on every branch.
The resulting files matched Mistral's earlier feedback-only repair byte for
byte. The inherited draft already passed those same 32 checks.

The successful two-call Luna path cost 88.2% less than the successful fresh
Sol call on this case. Using ordinary token rates without cache adjustments,
the comparison was 4,998 versus 42,030 micro-USD. These are gateway estimates.
The two policies saw different inputs, the task was exposed, and each arm had
one draw. Failed experimental arms also consumed budget. The narrower result
is that the saved draft could be recovered cheaply with a test available to the
worker. Both calls on the successful path used Luna.

Across the seven experimental calls, estimated new spend was 69,606 micro-USD.
Including the shared draft generation once brings that subtotal to 72,851
micro-USD. Earlier experiments and development of the public test incurred
separate costs. The 5,861 figure describes one successful policy path.

## Reproduce the successful edit

Use the task revision and the saved failed draft from the
[resolver error-path qualification](resolver-error-path-qualification.md).
In `balancer/grpclb/grpclb.go`, find the withdrawal branch that refreshes
backend subconnections and then calls
`lb.manualResolver.UpdateState(resolver.State{})`. The successful revision
replaces that one call with a blank line and leaves the other file untouched.
Run the original suite on the candidate. Copy the
[public test](../../benchmarks/fusion/probes/grpc-resolver-error-path_test.go)
into the package for the separate public check.

The verifier sealed the public-passing selections before running the official
suite. The public probe was developed after inspection of the previously graded
official error path. Its asynchronous routing observation lasts 600 ms.
Rapid withdrawal and re-addition across successive stream generations remain
outside the demonstrated guarantee.
