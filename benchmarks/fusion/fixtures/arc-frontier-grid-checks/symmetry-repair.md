# Can two frontier answers contribute different correct parts of one grid?

The previous color-count rule discarded correct answers and missed five available Claude rescues. This comparison uses a property of the demonstrated outputs rather than a correspondence between input and output. It allows the delivered grid to contain parts from both recorded frontier proposals. This cohort was used in earlier ARC-AGI-2 studies, so this is a new policy on a known archive.

## Registered policy

Use the same official 120-task inventory, the pinned archive digest from `color-results.json`, both submitted attempts from GPT-5.4 Pro xhigh and Claude Opus 4.8 high, and the same per-task alignment. Use first GPT as the primary anchor, with first Claude or the second GPT as alternatives. Separately reverse the anchor, using first GPT or the second Claude. Report the intersection of submitted files and the complete cohort separately.

Inspect only demonstration **outputs** to infer mirror symmetry across rows, columns, either square diagonal, or under a half turn. Require at least two distinct nonconstant demonstration outputs. Retain each symmetry only if it nontrivially moves cells and exactly preserves every demonstrated output. On the returned anchor, use only transforms applicable to its shape. Partition its cells into orbits under all such transforms. A correct-looking orbit is monochrome. Request a peer only when a valid anchor contains a nonuniform orbit. A malformed or absent anchor is ineligible. For an alternate with the same dimensions, copy a whole conflicting orbit only if every alternate value on that orbit agrees. Retain all other anchor cells. All dispatch and repair decisions precede grading and cannot access the official test output.

Controls use each anchor alone, its own second draw with identical orbit repair, strict per-orbit majority of anchor colors without a peer, and full alternate replacement on the identical trigger only when it satisfies every applicable symmetry. Grade a single delivered grid. Report task-balanced exact accuracy, board rescues/harms, peer reads, responses different from both complete submissions, and exact new grids when both members were wrong. Count gold violations of demonstration symmetry separately. Archive-replay units are board records. The study allocates no paid calls or new weights. A selective mixed benefit requires beating the best direct first attempt and the matched same-family orbit repair. A constructive rescue must additionally produce an exact grid from two individually incorrect submissions.

### Secondary upper bound after observing the symmetry result

Hold all candidate identities fixed. Before calculating any cell-wise ceiling, register an explanatory bound over **every** complete board. A pair can return an existing correct answer if either whole grid is exact. When neither whole grid is correct, count a potential constructive rescue only if both shapes equal the target and every target cell is present at its exact coordinate in at least one submission. Report that number for first GPT + first Claude, GPT twice, and Claude twice, plus boards missing at least one target cell or lacking two correctly shaped candidates. For each extra potentially recoverable board report whether the original symmetry policy would even have triggered for each included first-draw anchor. This diagnostic uses official outcomes only after selection. No live policy can use it.

## Outcomes

On the fully returned 102 puzzles (138 boards), first GPT solved 121 boards and first Claude solved 100. Nine boards had a qualifying demonstration symmetry. Five official test outputs broke one of the inferred symmetries. GPT triggered five additional board reads and Claude triggered four. Each alternate left every delivered grid identical to the anchor. Neither the peer nor the same-model retry supplied a unanimous replacement for a conflicting orbit. Strict anchor majority changed zero outputs. Including the five incomplete puzzles gave the same result on the 146 available boards.

| Pair on complete boards | At least one whole answer exact | Both wrong, every target cell offered | Both wrong, a target value missing at its coordinate | Both wrong, incompatible shape |
| --- | ---: | ---: | ---: | ---: |
| GPT + Claude | 126 | 1 | 10 | 1 |
| GPT twice | 128 | 2 | 7 | 1 |
| Claude twice | 107 | 2 | 19 | 10 |

Even an outcome oracle choosing each coordinate separately could recover only one extra exact board from GPT and Claude. It could reach 127/138, compared with 130/138 for two GPT draws under the same oracle. The mixed pair's sole such board was also recoverable from two GPT draws. Neither anchor triggered there. These ceilings concern copying values at the same coordinate. A newly inferred transformation could produce values neither submission supplied at that position.

The mixed pool therefore has more room to improve through identifying an existing correct whole answer (five Claude rescues over first GPT) than by splicing wrong grids (one additional board). Deployable evidence to identify those five remains a separate requirement. The earlier [color-count check](color-conservation.md) missed all five.

From this directory, run `python3 -B symmetry_repair.py "$cache" | diff - symmetry-results.json` with the same archive layout as the [frontier replay](README.md). Run `python3 -B -m unittest test_symmetry_repair test_color_conservation` for the focused checks.
