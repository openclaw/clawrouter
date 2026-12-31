# Gemini aliases and usage charges

Google [routes these older IDs](https://aistudio.google.com/docs/deprecations)
to replacement models. The router preserves the requested ID, request body
and upstream URL. `availability.servingModel` documents Google's mapping;
it neither rewrites a request nor promises that a project has access.

| Requested | Google serves | Standard | Flex | Priority |
| --- | --- | --- | --- | --- |
| gemini-2.5-pro | gemini-3.8-flash | 1.50 / .15 / 7.50 | .75 / .075 / 3.75 | 2.70 / .27 / 13.50 |
| gemini-2.5-flash | gemini-3.5-flash-lite | .30 / .03 / 2.50 | .15 / .02 / 1.25 | .54 / .05 / 4.50 |
| gemini-3.5-flash | gemini-3.6-flash | 1.50 / .15 / 7.50 | .75 / .075 / 3.75 | 2.70 / .27 / 13.50 |

[Prices](https://aistudio.google.com/docs/pricing) checked 2026-12-30, in USD
per million uncached input / cached input / output tokens, including thinking
in output. The two 2.5 redirects took effect on December 1. The 3.5 Flash
mapping uses its observation date. The 3.6 and 3.8 cards retain the published
upper bound starting January 1, 2027. Through December 31, 2026 the temporary
half-price promotion can make the invoice lower. Flash-Lite uses the published
rates, not an audio ceiling. Hosted tools and stored context still require
separate qualification. Fixed policy charges do not change.

Only newly prepared requests use the new cards. In-flight operations keep
their selected pricing; recorded events and pending settlements are not
repriced or replayed. Rolling back restores the former cards for new requests.
