# MIME repair and equivalent URI spellings

The cascade passed one of three runs against the original tests; cheap-only
and strong-only passed none. That score does **not** establish a functional
Fusion gain. All three strong-only failures concern literal `+` versus `%2B`
in a URI parameter. A separate, limited URL check found equivalent decoded
headers without a fragment. Consumer-level validation remains necessary.

## Task and qualification

The [original Clawdex change](https://github.com/openclaw/clawdex/commit/ec2086ec23e0bcf0f6412f5c1e9f79aac7c6f1ad)
validates avatar MIME metadata, encodes components in PHOTO data URIs, and
preserves existing output when metadata is invalid. An exposure scan found
no earlier model requests for this task or its exact parent revision in the
retained campaign history. This does not establish absence from training data.

Qualification reused the exact offline module bundle and existing compiler.
It preserved binary fixtures and all original assertions. The parent passed
its twelve existing tests. Public checks added the injection regression,
giving thirteen functions and nineteen observations: the parent failed at
runtime and the reference passed. The withheld encoding function adds eight
observations; the reference passed all twenty-seven full observations.

The withheld test directly calls a new internal helper. Full parent
compilation therefore had to fail solely for that missing helper. Every
model received the required signature,
`func photoMediaType(value string) (string, error)`, to prevent an otherwise
correct inline implementation from failing merely for using another name.
Its implementation and withheld cases were not supplied. This is the original
task with a disclosed test interface. Public compilation excluded the withheld
function; complete grading retained it.

## Comparison

Three rotated draws compared cheap → cheap → cheap, strong → strong → strong,
and cheap → cheap → strong, stopping on a public pass. The models were
`openai/gpt-6-luna` and `openai/gpt-6.1-terra`, using frozen campaign tariffs.
Full grading ran after all inference. One cascade reached its strong fallback;
the other two stopped after their second cheap call.

| Policy | Original-test passes | Calls | Model cost (USD) | Total workflow time |
| --- | ---: | ---: | ---: | ---: |
| Cheap-only | 0/3 | 6 | $0.007443 | 71.175 s |
| Strong-only | 0/3 | 3 | $0.040161 | 85.994 s |
| Cascade | 1/3 | 7 | $0.022030 | 87.523 s |

Times include inference and public verification, excluding initial
qualification, reused warmup, and later full grading. These are repeated draws
on one task, not nine independent tasks. All full receipts were valid and
complete; none skipped a test.

The [complete data](fusion-vcard-mime-study.json) retains every call's usage,
cost, public outcome, full failed-test names, qualification hashes and the
separate encoding diagnostic. Sixteen new calls cost **$0.069634**. Settled
campaign spend is **$338.337300** of **$400**, leaving **$61.662700** with no
outstanding reservation. Cache-neutral comparison costs are also retained;
they are distinct from the actual call charges.

## Why the apparent gain needs another check

All strong-only failures returned a literal `+` where the assertion expected
`%2B`. After percent decoding, both headers contain the same parameter value;
neither creates a URL fragment. By contrast, five failed assertions in the
cheap-only or cheap-ended cascade outputs left `#` unescaped. The URL parser
interpreted it as a fragment and changed the available header.

This distinction matters. [RFC 2397 section 3](https://www.rfc-editor.org/rfc/rfc2397.html#section-3)
requires MIME components to use URL escaping as necessary, while
[RFC 2045 section 5.1](https://www.rfc-editor.org/rfc/rfc2045.html#section-5.1)
does not include `+` among MIME token separators. These sources and the
observed decoded equality raise a plausible overconstraint in the exact
assertion. They do not prove every candidate equivalent in a real consumer.
The [Fetch Standard's data-URL processing](https://fetch.spec.whatwg.org/#data-urls)
also differs from simply percent-decoding the complete header.

The diagnostic used Node's URL parser and `decodeURIComponent` on the exact
actual/expected strings from failed assertions. It was performed after the
comparison and did not replace or alter the original scores. It is a narrow
representation check, not a MIME-consumer test or a revised benchmark result.

Further paid repeats should wait for consumer-level semantics and prospective
grading criteria that accept equivalent representations. Production routing
and Fusion defaults remain unchanged.

A subsequent [Fetch consumer diagnostic](fusion-data-url-consumer-study.md)
replayed every failed assertion. It confirms that the plus variants preserve
the payload but produce different parsed MIME parameter values; parameter
order is equivalent, and literal fragments prevent loading. The earlier
decoded-header equality is not a consumer-equivalence verdict.
