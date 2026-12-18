# A smaller source window fixed the same formatter behavior for less

On the formatter task, both Luna calls fixed the reported object-placeholder behavior. The windowed call used 1,043 input tokens and cost $0.000307. The full-file call used 1,452 and cost $0.000452. Both passed the original suite and failed the updated suite on its first new numeric-placeholder assertion. On the serializer task neither model implemented traversal limits. Eight calls cost $0.004316 at the recorded tariffs.

| Package | Model | Full source | Smaller window | Full / window cost (USD) |
| --- | --- | --- | --- | ---: |
| Formatter | Luna | 10/10 | 10/10 | 0.000452 / 0.000307 |
| Formatter | Mistral Small | 4/10 | 4/10 | 0.000264 / 0.000218 |
| Serializer | Luna | Truncated | Truncated | 0.000780 / 0.000745 |
| Serializer | Mistral Small | Truncated | 4/8 | 0.000973 / 0.000577 |

Scores count the frozen feature and compatibility checks. The original formatter passed 4/10 and the original serializer passed 4/8. Both upstream fixes passed all their checks. Truncated responses produced no artifact. The serializer Mistral edit accepted options in the signatures but never passed them into the traversal. It agreed with the parent on all 78 additional observations.

## What was held constant

The first qualifying change in each of three local package histories was nominated using its subject and changed paths. Two qualified. The fixed scan found no eligible `rfdc` change. Each included package had one editable file. The analyst selected the source ranges from the parent and wrote a behavior brief. The formatter PR description also exposed an implementation hint to the analyst. Each model received the same package brief and line-range edit format in both views, with an explicit source range and the same 1,024-token output cap. Edits were applied against the entire frozen source. The order was counterbalanced. There was one draw per cell, with no retry, fallback or strong-model control. These are public historical tasks.

- [quick-format-unescaped #36](https://github.com/pinojs/quick-format-unescaped/pull/36) compared 65 of 109 lines with all 109. The brief covered undefined object or JSON placeholders. The updated tests also covered numeric directives and null values.
- [fast-safe-stringify #56](https://github.com/davidmarkclements/fast-safe-stringify/pull/56) compared 145 of 176 lines with all 176. The brief covered explicit depth and sibling limits for normal and stable serialization, circular references and restoration of input objects.

The eight predeclared pairings used the two providers at each scope and the two scopes for each provider. The serializer had four pairs with a missing artifact. All four formatter pairs proposed conflicting edits to the same lines. No new union was eligible. Three formatter pairs contained a visibly passing Luna result. All three selected an artifact that failed the broader updated suite. The eight pairings reuse the eight physical calls.

## Following the missed numeric case

Both formatter Luna artifacts matched the upstream reference on 27/27 generated object-placeholder cases and 177/189 other cases. Both preserved the parent's outputs on all 189 other cases. The post-dispatch matrix includes numeric placeholders where upstream intentionally changed the behavior. It was used for diagnosis only.

After seeing the broader suite fail, the evaluator extended each Luna edit to the two numeric branches. Each branch had the same two preceding source lines and a single-line conditional `break` in the same switch. The transfer retained each numeric branch's original predicate and substituted the donor's block body. Both resulting patches passed all 68 original and all 84 updated upstream assertions and matched the reference on all 216 generated format strings. The updated suite includes the original assertions. This was an evaluator-designed repair on a known failure, with zero additional model calls. It gives a candidate rule for a future sealed task.

## Replay

From this directory, use Python 3 and Node with local Git checkouts containing the parent and reference objects. The driver reads those objects, verifies their source hashes, applies the recorded edits in a temporary directory, and checks the behavior and reference-agreement counts. The machine report contains the instructions, source ranges, all eight responses' admission outcomes, per-call cost estimates, admitted edits, pairings and retrospective edits. [Machine report](results.json)

```sh
python3 replay.py quick-format-unescaped /path/to/quick-format-unescaped
python3 replay.py fast-safe-stringify /path/to/fast-safe-stringify
```

The recorded upstream suites ran separately on Node 24 in a network-disabled Linux container. For the formatter we counted assertions reached and checked that the test module returned on successful runs. For normal and stable serialization we checked top-level TAP results against their plans using tap 12.7.0 and clone 2.1.2. Each parent serializer suite passed 20/20 subtests. On each updated suite the original and Mistral-window sources passed 20/22, and the upstream fix passed 22/22. Each parent formatter test file contains 68 assertions and its updated revision contains 84. The local replay above exercises the frozen checks and differential matrix. The two license files cover the upstream source excerpts.
