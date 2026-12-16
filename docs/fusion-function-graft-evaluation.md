# Function-level Fusion: development evaluation

A bounded function-transfer experiment rescued one archived model pair, but
added no success in three fresh Luna/Sol pairs. A Luna-only control produced
one public-test pass that failed hidden grading. These are development
results on one previously exposed terminal-output source; they do not support
enabling this operator by default.

[Machine-readable results](fusion-function-graft-results.json) include costs
and receipt hashes. The private source, prompts and responses are omitted;
this report is not a standalone reproduction package.

## Operator

The experiment compares corresponding functions against the original source.
A donor is eligible when it changed a function that the receiving candidate
left byte-for-byte unchanged. The operator tries the raw function transfer.
It also tries a narrow call adaptation: append a trailing boolean literal
when every matching call elsewhere in the receiving file ends in that same
literal and the transferred call does not. This is a syntax heuristic, not
type resolution or proof that the adaptation preserves meaning.

A native compiler and public tests reject invalid candidates. The policy
keeps a complete public-passing original when one exists; otherwise it picks
the first public-passing transfer in frozen order. Selections precede hidden
grading. The operator preserves original tests and adds no model call.
This experiment is separate from the released
[anchored edit-union helper](fusion-anchored-edits.md); its Go-specific transfer
heuristic is not enabled in that helper or the Worker.

## Saved-pool results

The three saved pairs came from Luna and Terra. Each pair includes both
original generation charges, including unusable responses. The six original
calls cost $0.029887 in total; replaying them incurred no new model charge.

| Pair | Whole selection | Graft policy | Outcome |
| --- | --- | --- | --- |
| 1 | Fail | Fail | Luna returned no usable artifact; no donor pair existed. |
| 2 | Pass | Pass | Terra already passed; no graft needed. |
| 3 | Fail | Pass | One function transfer with two call adaptations passed. |

The third pair motivated the operator. The other two pairs were then retained
without filtering on their earlier outcomes. This is post-hoc development:
three samples of one source are not three independent bugs. The 13 native
evaluations include original/reference qualification, whole-file diagnostics,
raw and adapted transfers, and the remaining pairs. The untouched source
passed all 22 original tests. The reference and successful full grades passed
25 top-level tests and 56 terminal events. No new model calls were made for
these saved-pool experiments.

## Fresh-pair replication

The separate frozen experiment uses three new Luna/Sol pairs, with all six
calls completed before public grading and all three selections saved before
hidden grading. These pairs use Sol, while the archived pool used Terra; their
scores are reported separately. Its predeclared threshold is at least two additional
full-suite successes and no losses against whole-answer selection. The model
reservation is capped at $0.445656; native checks are capped at 36.

All three Sol candidates passed the full suite. Luna had two public-failing
candidates and one unusable response. Whole-answer selection and the graft
policy therefore both passed 3/3, with zero incremental wins or losses. The
predeclared repeatability threshold was not met: no graft was needed in these
fresh pairs.

Six physical calls cost $0.092459. Eight native evaluations checked the five
usable candidates publicly and the three selected Sol candidates fully. This
is a negative result for incremental value in this sample; it does not erase
the earlier rescue, and that rescue does not establish repeatable gains.

## Same-model control

Before fresh public grading began, a separate plan fixed all three two-way
combinations of the three Luna samples. These pairs share samples and are not
independent trials. Original public verdicts were reused from audited receipts.
The control introduced no model calls and made two new native evaluations.

| Luna pair | Whole selection | Graft public selection | Full result | Attributed model cost |
| --- | --- | --- | --- | ---: |
| 1 + 2 | Fail | None | Fail | $0.003864 |
| 1 + 3 | Fail | Pass | Fail | $0.003965 |
| 2 + 3 | Fail | None | Fail | $0.003683 |

The missing second Luna artifact prevents grafting in two pairs. The one
eligible function transfer passed public tests, was selected, and then failed
the hidden check. Both policies therefore scored 0/3. This is a verifier
coverage failure, not a successful cheap replacement for Sol.

The three Luna calls cost $0.005756 physically, already included in the fresh
batch's $0.092459. Pair costs include both constituent calls and must not be
summed as new spend. No retry or alternative selection followed hidden failure.

## Limits

The source was already exposed, and the transfer heuristic was designed after
seeing its public failures. Original tests and the added hidden check improve
confidence in this fixture; they do not establish semantic correctness in
general. Verification time is excluded from model charges. Cache-neutral costs in
the JSON reprice all input at the ordinary input rate; they are counterfactual
prices, not additional charges. Missing artifacts,
incompatible interfaces and source overlap all limit coverage.

[PatchFusion](https://arxiv.org/abs/2607.01597) studies deterministic fusion of
repeated edit evidence without test outcomes. This experiment instead uses
public verification and a different eligibility rule; it is not a replication
of that paper. [CodeTriage](https://arxiv.org/abs/2610.15894) motivates testing
small learned search policies later, after this simpler operator earns a
broader evaluation.
