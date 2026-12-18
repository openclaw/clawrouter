# Recovering a semver fix from partial repairs

A saved Luna draft preserved common prerelease and build suffixes but mishandled digit-leading identifiers and numeric build strings in right-to-left scans. A joint repair fixed the identifier and regressed the scanner. A file-scoped Luna repair fixed the scanner. Combining their two files passed all 14 public examples, both original affected suites, both suites with the upstream test update, and 24/24 transfer examples. The saved draft passed 10/24 transfer examples. The strongest mixed Mistral/Luna pairing stopped at 13/14 public examples.

This is one retrospective feature with an exposed starting patch. We chose the donor pool after inspecting public failures. We sealed the selected artifact before grading its transfer examples. The 24 examples cover four suffix families and several text layouts. They are correlated variations within the same task. The result supports testing file combinations when whole repairs regress different behavior. Both winning edits came from the same model.

## Reproduce

Use the parent of the upstream feature, `816c7b2cbfcb1986958a290f941eddfd0441139e`, from an existing node-semver checkout. The upstream comparison uses `a7ab13a46201e342d34e84a989632b380f755baf`. Supply the dependencies for those revisions. Run generated code in a disposable environment with the source mounted read-only and network disabled. [Upstream feature and issues](https://github.com/npm/node-semver/pull/671)

`seed.patch`, `selected.patch` and `calibration.patch` each apply directly to the parent. The calibration patch is a hand-assembled positive control. `joint-repair.patch` and `scoped-repair.patch` each apply on top of the seed. The scoped donor has Mistral's regex and Luna's scanner. Recreate the selected source by taking `internal/re.js` from the joint donor and `functions/coerce.js` from the scoped donor.

For an existing package tree at the parent with dependencies available, apply one parent-relative patch and run the fixture in a separate process. Use an absolute path to the fixture directory.

```sh
git -C "$case_dir" apply "$fixture_dir/selected.patch"
node "$fixture_dir/probe.cjs" "$case_dir"
```

The command prints scores by group and each failed example. Exit 0 means all examples passed and exit 1 indicates a failed example. Run `node test/internal/re.js` and `node test/functions/coerce.js` from the package tree to reproduce the original affected suites. For the updated-suite check, overlay only `test/functions/coerce.js` from the upstream feature commit and run both commands again.

| Source | Public / 14 | Development / 36 | Transfer / 24 |
| --- | ---: | ---: | ---: |
| Parent | 5 | 18 | 8 |
| Upstream feature | 12 | 33 | 10 |
| Saved Luna draft | 12 | 33 | 10 |
| Calibration control | 14 | 36 | 24 |
| Selected file pair | 14 | 36 | 24 |

The public group includes a prior development example and a case found in source review. The 36 development examples include nine legacy RTL configurations where numeric suffix characters were removed so they could not become separate coercible versions. The transfer group covered separate version literals and retained numeric suffixes.

## Which files mattered

Each cell gives the public score and number of original suites passed. The rows select the regex file and the columns select the scanner file. All nine pairs were checked. Only one reached the transfer gate.

| Regex source | Seed scanner | Joint scanner | Scoped scanner |
| --- | ---: | ---: | ---: |
| Seed | 12/14, 2/2 | 11/14, 1/2 | 13/14, 2/2 |
| Joint | 13/14, 2/2 | 12/14, 1/2 | **14/14, 2/2** |
| Scoped | 12/14, 2/2 | 11/14, 1/2 | 13/14, 2/2 |

We first replayed two homogeneous and both heterogeneous pairings using the original four per-file worker responses. Replay required matching exact request hashes and reproduced both homogeneous outcomes. Luna's scoped regex response was truncated. Recombining Mistral's regex and Luna's scanner produced the 13/14 lower-right cell. We then evaluated the nine file pairs above with the seed, the joint Luna repair and that mixed artifact as donors.

## Cost and compatibility

The initial seven-call pilot cost $0.008913. Four anchored comparison calls cost $0.009396. Six line-range repair calls cost $0.011315. Total generation spend was **$0.029624 across 17 calls** at recorded gateway estimates. A joint call had a 6,144 output-token limit, and each of two scoped calls had a 3,072 limit. The selected files used $0.001719 for the seed, $0.002344 for the joint repair and $0.001893 for the scoped scanner, totaling $0.005956 in attributable generation. Finding those files also consumed the unsuccessful calls. Replays used local compute and made zero provider calls.

A separate post-selection check scored 180/180 on strict complete-version coercions and 18/30 on loose inputs. Its 1,296 default coercions and 216 strict/loose parses matched the parent. Native reproduction confirmed two limits identified in source review.

- With `{loose: true, includePrerelease: true}`, coercing `1.2.3-01+ci` returns stable `1.2.3` and drops `ci`. The loose parser returns `1.2.3-1` with build `ci`. The parent and upstream feature also dropped it on coercion.
- The shared exported `PRERELEASE` and `PRERELEASELOOSE` regular expressions change their prefix capture for `-1a` from `1` to `1a`. Callers using these lower-level expressions can observe that change.

The experiment changes no deployed router behavior. Patches containing node-semver source carry its ISC license.
