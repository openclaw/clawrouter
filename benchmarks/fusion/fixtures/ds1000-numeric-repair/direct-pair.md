# Does the numerical cascade beat both standalone models?

The Qwen-led study observes a blind Llama answer only after the public case fails. Complete the blind pair on the same 80 origins before comparing either collaboration order. Reuse all 80 Qwen seed-37 originals and all 19 Llama seed-113 originals previously acquired. Collect only the remaining 61 Llama originals with identical weights, messages and sampling parameters. Bind the complement to the original sealed journals, regrade both texts using the native grader, and report the overlap separately for each library.

For each direction, call the peer when the first public example fails. Accept a public-passing peer, otherwise retain the lead. Count all dispatched calls. Compare the resulting held and full solves to each model alone, then compute an explicitly retrospective upper bound by choosing either full solution. Count successful alternatives hidden by an incorrect public pass separately from opportunities where neither draw solved the task. All observations reuse the original qualified benchmark cohort. Both directions consume the same two draws per task in the offline comparison. Only the cost of the calls actually dispatched is attributed to each policy.

## Reproduction

From this fixture directory, `node direct-pair.mjs | cmp - direct-pair-results.json` replays all four policies on the committed grades. It checks all 80 Qwen and 19 overlapping Llama grades, answer hashes and usage against the repair study.

With the pinned native environment and all three sealed journals, run `python3 -B direct_pair.py grade "$cache" | cmp - direct-pair-grades.json` for complete native regrading. `direct_pair.py complete "$cache" --acquire` can fill the missing Llama requests on the original sealed repair study. The harness checks request identity when reusing an earlier draw.
