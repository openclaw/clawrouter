# Can frontier-written tests choose between frontier patches?

We froze two historical JavaScript tasks, original and updated suites, a differential panel and the selection rule before requesting patches. GPT-6.1 Sol and GPT-6.3 Astra each produced one independent patch and one independent set of tests per task. Test authors saw the public requirement, the same pre-change source and the test interface. They saw neither candidate. No historical expected outputs were used to qualify their proposed assertions.

| Task | Sol solo | Astra solo | Sol author expectations matching upstream | Astra author expectations matching upstream | Selected outcome |
| --- | ---: | ---: | ---: | ---: | --- |
| Adjacent formatting placeholders | $0.010364 | $0.049164 | 3/4 | 3/4 | Both policies chose Sol. Both drafts passed the updated assertion suite and matched 552/576 panel cases. |
| Configurable merge predicate, JavaScript runtime | $0.015429 | $0.063804 | 2/4 | 3/4 | Only Astra's patch was admitted. It passed the five original suites, failed the added feature suite, and matched 60/67 cases outside the proposed inputs (63/72 overall). |

Across these issues, 11/16 proposed expectations agreed with the historical implementation. All eight formatter assertions produced identical observations on the two patches. Both authors selected the same formatter as the cheaper-eligible baseline. The initial merge trial had one admitted draft, so it cannot measure discrimination between two candidates.

One formatter discrepancy illustrates the limits of treating the historical implementation as the specification. Given `x%d%sy` and arguments `['x', 9]`, both patches emitted `xNaN9y`. Upstream emitted `xNaN%sy 9`. Both patches support the maintainer's adjacent-placeholder example. The remaining 24 differential misses measure compatibility with that historical revision.

One-shot drafting and both independent test authors cost $0.250744 across eight physical calls. No retry was made. On formatting, generating both drafts and applying the Sol or Astra author's tests cost $0.068182 or $0.106892. On the merge task the corresponding prices were $0.086614 and $0.127817. The cheaper-eligible policy also generates both drafts and cost $0.059528 and $0.079233 respectively. Both solo generations are priced separately in the table.

## Recovery of the rejected draft

One of Sol's four merge edits supplied line 172 for a 171-line file. Its search text occurred exactly once at a line boundary. The original admission step discarded the whole patch. A separate, post-outcome replay changed only that hint to the position of the existing search text. The [Fusion admission fix](https://github.com/openclaw/clawrouter/pull/2087) produced the same source digest from the unmodified response.

The recovered Sol patch passed the original suites, failed the new maintainer suite and matched the same 60/67 non-overlapping and 63/72 overall cases as Astra. Neither author's four tests separated the recovered candidates. With both patches available, the same policy selected cheaper Sol on ties. For three merge assertions the candidates and the test author agreed with each other and disagreed with upstream.

## How selection and grading work

Only bounded declarative cases can reach the runner. It checks their shape and removes duplicate inputs within each author's response. It retains validly expressed expectations even when behavioral grading later disagrees. Each candidate runs the original suites twice for the reviewer-free baseline. Each reviewer policy separately runs only its own cases twice and requires stable observations. Among eligible programs, each policy picks the one that matches more of that author's expectations. Ties go to the lower recorded generation charge.

After selection, the replay runs updated maintainer suites and compares the held-out cases with the pinned upstream behavior. The held-out score excludes any exact input proposed by either author. The formatter panel crosses adjacent and separated placeholders, argument lists and calling conventions. The merge panel covers a finite vocabulary, so removing duplicate proposed inputs matters. A complete resolution in this study requires the original suites, updated suites and all non-overlapping cases. The two tasks, their correlated inputs and a single generation per role place a tight limit on generalization. The five registered original merge suites omitted the package’s browser-simulation suite, which runs under Node. A supplemental replay of that suite passed on the parent, reference, Astra patch and recovered Sol patch. It played no role in selection or the registered resolution metric. The study covers JavaScript runtime behavior for the merge feature. Type declarations were outside the experiment.

## Reproduce

Use Node 24, Tape 5.7.5 and these four unmodified Git archives. Historical source and tests remain in the upstream repositories. [Formatting change](https://github.com/pinojs/quick-format-unescaped/commit/947282edb5b9ac2dcbc493138dfd255e3817ba80) · [Configurable merge predicate](https://github.com/fastify/deepmerge/pull/68)

```sh
mkdir -p "$exports"
for rev in 3bdf421903de438df35d9e2b40e0ee124ad9cdbb 947282edb5b9ac2dcbc493138dfd255e3817ba80; do
  mkdir "$exports/$rev"
  git -C "$FORMAT_REPO" archive "$rev" | tar -x -C "$exports/$rev"
done
for rev in df6f4e1dce00e8d32a350c53e90671f0dbda26f6 a55ac2e1763968953bf067111d4812f68d43dec1; do
  mkdir "$exports/$rev"
  git -C "$DEEPMERGE_REPO" archive "$rev" | tar -x -C "$exports/$rev"
done
node replay.mjs "$exports" "$TAPE_NODE_MODULES"
```

Run the command from this fixture directory. `TAPE_NODE_MODULES` contains `tape/package.json`. The original qualification used a fresh read-only, network-isolated Node container with no provider credentials. Replay checks tree and patch hashes, original and updated suites, individual author and candidate observations, selection costs and panel verdict digests.
