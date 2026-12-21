# Fill missing grid answers with a second model

For an ordered request containing one or more ARC-style grids, name the expected slots before calling a model. Collect a lead response as JSON Lines. Each record has a unique request ID, the ordered slot names, and one board per slot. A board is a rectangular array with one to 30 rows and columns and integer colors from zero to nine. A null or malformed board is missing. An incorrect board count makes the entire bundle unusable because the positions cannot be trusted.

```json
{"id":"example","slots":["left","right"],"boards":[[[1,2]],null]}
```

Plan which requests need a peer. The plan reports missing slot names and keeps the full slot order. Ask the peer the original question and request **all** its boards in the original order.

```sh
node scripts/fusion-grid-cascade.mjs plan leads.jsonl
```

For that example the peer file could contain:

```json
{"id":"example","slots":["left","right"],"boards":[[[9]],[[3]]]}
```

```sh
node scripts/fusion-grid-cascade.mjs apply leads.jsonl peers.jsonl
```

The result contains `[[[1,2]],[[3]]]` and `responses_used: 2`. A healthy lead needs no peer record. A completed peer with `boards: null` leaves missing slots null. Peer records may arrive in any order. Missing, duplicate or unsolicited records and mismatched slot order cause the command to fail before emitting results. The caller owns dispatch, provider permissions and charges. The two commands read local files.

## Qualification

The actual CLI reproduced all delivered boards and sparse request sets in five public replays. On 400 ARC-AGI-1 puzzles, GPT-5 → Claude Sonnet 4 scheduled 19 peer requests and recovered four boards, raising exact accuracy from 224/419 to 228/419 with no losses. On 94 ARC-AGI-2 puzzles, both GPT-5.4 Pro xhigh and Claude Opus 4.8 high supplied structurally valid first answers for **all 126 boards**. Running the planner in either direction requested zero peers and recovered zero errors. A schema check detects missing or malformed outputs. A valid incorrect grid passes it. [CLI results](grid-cli-results.json) · [Recorded source costs and error accounting](https://github.com/openclaw/clawrouter/blob/dd43cc2e7997e7db2521dcb92fdcc61c96fcfdef/benchmarks/fusion/fixtures/arc-frontier-grid-checks/source-failures.md)

To rebuild the full-decisions comparison, use the [two cache layouts](program-routes.md):

```sh
python3 benchmarks/fusion/fixtures/arc-frontier-grid-checks/check_grid_cli.py "$ARC1" "$ARC2"
node --test test/fusion-grid-cascade.test.mjs
```
