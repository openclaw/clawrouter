# Localized readiness repair: cheaper development, incomplete coverage

A localized Luna correction of its earlier candidate passed the same 8 public
checks and 58 original regressions as the independently run Sol baseline. Its
two-call lineage cost $0.002644 observed ($0.002294 cache-neutral), versus Sol's
$0.041739 ($0.034744 cache-neutral). This is a human-localized development result,
not a fresh workflow win: the failing function was selected after inspecting
the earlier output, and reviewer/orchestration work is outside those estimates.

Both model candidates then failed three additional provenance diagnostics. The
original reference also failed those diagnostics. Neither candidate is promoted
under that expanded requirement. The [report](../../benchmarks/fusion/localized-readiness-report.json)
keeps the original checks, later diagnostics, rejected attempts and full cost
lineage separate.

| Variant | Model calls in artifact lineage | Observed estimate | Cache-neutral estimate | Original public + regressions | Later diagnostics |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original Luna + localized Luna correction | 2 | $0.002644 | $0.002294 | 66/66 | 0/3 |
| Independent original-prompt Sol | 1 | $0.041739 | $0.034744 | 66/66 | 0/3 |
| Original Luna + localized Groq correction | 2 | $0.002513 | $0.002163 | Rejected at edit admission | Not run |

## What was tested

The [prior three-arm trial](readiness-cheap-interrupted.md) stopped after Groq
returned HTTP 400. That result remains interrupted. These follow-ups reuse the
same task, source revision and public fixtures; they do not rewrite its score.
No previously made model call was repeated.

First, two independent Groq transport probes requested an empty edit object with
the same strict schema. Both short context and a realistic 53 KB request worked,
costing $0.001094 together. The larger request used 14,094 prompt tokens. This
rules out a blanket request-size/schema rejection, but does not reveal the cause
of the earlier repair request's HTTP 400.

Next, a human selected the nine-line `clientFailure` function in the admitted
Luna candidate. The model saw that current window, read-only producer lines and
public failure feedback. A low-effort Groq correction cost $0.000219 but copied
display line prefixes into its edits, so admission rejected it. An independent
Sol call used the exact original request that had not been dispatched before
the interruption. It passed all 66 original checks.

A fixed four-cell study then planned Groq low/medium/high and Luna low, each with
2,048 completion tokens. Its first Groq request returned HTTP 400; the new
bounded diagnostics retained `invalid_request_error`. The workflow stopped
immediately, retaining $0.000991. The other three cells were not run, so this is
not an effort ranking.

The still-unrun Luna request was evaluated in a separate, single-call trial on
that provider. Its bytes matched the planned cell. It cost $0.000350 and produced
a valid correction. The initial native check was inconclusive: seven checks
passed and the last fixture was cancelled by its test timeout. That fixture
passed in isolation, then the unchanged candidate passed a complete public
rerun and all 58 original regressions. The timeout record is retained; there
was no replacement model request or hidden-test feedback.

## Additional coverage

Source review identified missing provenance for native-control failures outside
the HTTP-error path. Separate full-CLI checks exercise a foreign version on
HTTP 200, a transport failure and malformed JSON. Both model outputs and the
original reference lose the native origin in all three cases. A manually
constructed positive control passes 3/3, demonstrating that these checks can
succeed; it is not a model result and was never supplied to a model.

These later checks expand the tested failure surface. They neither change the
original 66-check scores nor establish an unbiased average quality difference.
The model outputs remain available for inspection and further work.

## Accounting and implementation

All follow-up model calls cost $0.043402 in known estimates, with a further
$0.000991 held. Including the two original interrupted-trial calls gives eight
calls, $0.045696 known and $0.006281 held. The candidate lineage table excludes
other experiments from its path costs; campaign accounting includes them all.
These are client estimates and reservations, not invoices. All 18 owned native
containers for the original trial and these follow-ups were verified absent.

[PR #1939](https://github.com/openclaw/clawrouter/pull/1939) adds optional verified
candidate windows to normal Fusion repair hints. It lets callers perform this
kind of context reduction through the existing workflow. Its 172 focused tests
cover coordinate validation, changing line locations, complete-source rebasing,
peer preservation and unchanged budgeting. The live study above used explicit
human localization; it does not prove automatic window selection works.

The next useful comparison must choose windows automatically and freeze that
policy before another task. Keep the cheap model as a measured option, include
all planning and rejected-call costs, and qualify the complete candidate before
claiming a gain. No production source or default route changes here.
