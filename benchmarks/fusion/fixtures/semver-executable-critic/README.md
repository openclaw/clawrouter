# Can an executable reviewer improve a large model's patch?

Two historical npm/node-semver features each required two production files. GPT-6.1 Sol and GPT-6.3 Astra drafted independently. Fresh Sol and Astra reviewers each saw the same Sol patch, public example, original source and original regression verdict. They could propose up to three executable API or CLI calls. The original writer revised once for each review. [Truncate feature](https://github.com/npm/node-semver/pull/855) · [Release increment](https://github.com/npm/node-semver/pull/753)

| Task | Sol solo cost | Astra solo cost | Solo and revised holdout scores | Updated focused suite |
| --- | ---: | ---: | ---: | --- |
| Truncate function and root export | $0.010806 | $0.047944 | 160/192 | Increment passed, truncate failed |
| Release increment and CLI | $0.021774 | $0.129004 | 127/127 | Increment passed |

All four reviews proposed zero cases. Every original and revised patch passed its public example and its original increment regression suite. The executable gate retained the original Sol draft in all four paths. The unconditional gate accepted every revision. Both gates tied on the reported held-out scores.

The truncate misses clustered around `premajor` and `preminor`. For example, the models returned `2.0.0-rc.8` for `premajor` on `2.1.3-rc.8+local`. The upstream implementation returns `2.1.3-rc.8`. The study brief required preserving the prerelease portion. The upstream documentation more precisely describes these modes as removing only build information. The narrower brief and shared model behavior both matter when interpreting this miss.

| Task and reviewer | Draft + review | Draft + review + revision |
| --- | ---: | ---: |
| Truncate, Sol | $0.016655 | $0.021091 |
| Truncate, Astra | $0.055210 | $0.064364 |
| Release, Sol | $0.034883 | $0.061874 |
| Release, Astra | $0.123418 | $0.138181 |

The twelve physical calls cost $0.429878. The paths share their Sol draft. All four revisions were actually executed for the unconditional comparison. The middle column prices a policy that stops after an empty review. Direct solo remains cheaper on both tasks.

## Selection and grading

Only declarative cases within the public input contract can reach the runner. The qualifier checks proposed expectations against that bounded contract. The executable gate requires a repeatable failed case on the draft, passing observations in two fresh processes on the revision, the visible example and the original increment suite. Empty reviews and unstable observations preserve the original patch. The hidden panel and maintainer tests were evaluated after selection. The cases are correlated variants within two historical issues.

The replay reconstructs all eight patches, checks their digests, runs the original and updated focused TAP suites and reproduces case-by-case verdict digests. Use Node 24 and TAP 16.3.10. The input directory must contain unmodified Git archives of the four commits, each under its full SHA. The command uses Git objects already present in a local upstream checkout.

```sh
mkdir "$exports"
for rev in c368af612e521767e960419e6388c5129c857984 0d0a0a2582fb1486bc6cd255ba18819c441ed149 67e54785a0f871361230f84323cbb631b9b6d834 0864b3ce7932667013e0c7c5ec764777d4682883
do
  mkdir "$exports/$rev"
  git -C "$SEMVER_REPO" archive "$rev" | tar -x -C "$exports/$rev"
done
node replay.mjs "$exports" "$TAP_NODE_MODULES"
```

Set `exports` to a fresh directory path and `TAP_NODE_MODULES` to the dependency directory containing `tap/package.json`. The benchmark runs patch code and upstream tests. The recorded run used a read-only, network-isolated Node 24 container with no provider credentials.

The [follow-up replay](follow-up/README.md) isolates the effects of precise wording and a failing executable example on the same saved draft.
