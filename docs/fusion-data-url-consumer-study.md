# MIME consumer diagnostic

The [MIME comparison](fusion-vcard-mime-study.md) found three strong-only
failures involving `+` versus `%2B`. Percent-decoding the whole header made
those strings equal. An actual Fetch consumer preserves the distinction.

We replayed all nine failed assertions from that comparison through Node
v26.13.0's Fetch implementation, using the same fixed one-byte data URL
payload. We parsed each returned Content-Type with Node's `MIMEType` and
compared its essence and sorted parameters. No model calls, downloads, or
network requests were needed. The [complete observations](fusion-data-url-consumer-study.json)
pin the original result and earlier diagnostic by SHA-256.

| Difference | Assertion pairs | Payload equality | Parsed MIME equality |
| --- | ---: | --- | --- |
| Literal `+` versus `%2B` | 3 | Equal | Different parameter values |
| Parameter order | 1 | Equal | Equal |
| Literal `#` versus `%23` | 5 | Actual fails to load | Not comparable |

These are nine assertion pairs across eight failed workflows on one task.
They are not independent tasks. The parameter-order pair belongs to a
cheap-only workflow that also fails the fragment case.

The [Fetch data-URL algorithm](https://fetch.spec.whatwg.org/#data-urls)
processes MIME metadata separately from percent-decoding the payload.
Node's [MIMEType API](https://nodejs.org/api/util.html#class-utilmimetype)
exposes the parsed type and parameters. Treating the entire decoded header
as the consumer result loses that distinction.

This check does not identify which parameter spelling an actual vCard
application requires. It does establish that the earlier decoded equality
is insufficient to claim consumer equivalence. Both plus variants load the
same bytes, while their MIME parameter values differ. The original benchmark
scores remain unchanged: cascade 1/3, cheap-only 0/3, strong-only 0/3. A general
functional Fusion gain remains unproven.

The reusable observer is
[`scripts/fusion-data-url-diagnostic.mjs`](../scripts/fusion-data-url-diagnostic.mjs).
It always constructs a local `data:` URL with a bounded supplied header and a
fixed payload. It records load failure, URL fragment, returned Content-Type,
parsed parameters, and bytes. It does not grade a complete vCard, validate an
image decoder, or change routing defaults.

Run the focused check with:

```sh
node --test test/fusion-data-url-diagnostic.test.mjs
```

Further paid MIME repeats remain deferred until the intended consumer and
its prospective grading criteria are qualified. Campaign spend remains
$338.337300, with $61.662700 available and no outstanding reservation.
