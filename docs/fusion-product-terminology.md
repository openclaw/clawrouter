# Translate product strings and documents with a glossary

`scripts/fusion-terminology.mjs` builds an OpenAI-compatible chat request using the terms that occur in a source string. Give it your provider's model ID, product, language pair, source text and approved glossary. The caller chooses the endpoint and makes the request. The builder runs locally.

```json
{
  "model": "your-translation-model",
  "product": "Example",
  "from": "English",
  "to": "French",
  "source": "Open the Reading List.",
  "glossary": [{ "source": "Reading List", "target": "liste de lecture" }]
}
```

```sh
node scripts/fusion-terminology.mjs request input.json > request.json
node scripts/fusion-terminology.mjs check input.json translation.txt
```

Send `request.json` to your chat completions endpoint. Save the assistant's text in `translation.txt`. The second command reports the number of applicable entries, the number matched and any missing target terms. An empty glossary produces the direct translation request. To compare a direct answer fairly, check it against the same glossary as the guided answer.

Matching uses literal phrases with Unicode letter, mark, number and connector boundaries. It ignores case and repeated whitespace and normalizes Unicode to NFC. Both commands use the same source matching rule. The check measures the presence of approved terminology. Inflected forms, semantic correctness, markup preservation, and segmentation for scripts without word delimiters need their own evaluation.

For a report or manual, set `"textType": "document"` and use the product or domain name in `product`. The model receives instructions to preserve paragraph breaks, numerical values and markup. Both `request` and `panel-request` use those instructions. Omitting `textType` selects the existing UI translation prompt. The adviser character allowance includes the selected instruction.

## Choose between two translations with exact wording requirements

An entry can specify either a single `target` or a nonempty `targets` array of approved alternatives. Matching any alternative satisfies that source term. The check lists the first target as the label for each missing source entry. Use this when the wording itself is part of the product requirement.

```sh
node scripts/fusion-terminology.mjs select input.json first.txt
node scripts/fusion-terminology.mjs select input.json first.txt peer.txt
```

With only the first translation, `requestPeer` indicates whether any applicable term is missing. With both, `selected` is `peer` only if it covers additional terms and keeps every term the first translation covered. Otherwise it is `first`. The caller controls dispatch. On real Basque technical documents, this policy increased literal term coverage while decreasing reference quality and inflected-form coverage. Keep the check advisory when wording may need inflection. [GPT and Claude handoff benchmark](../benchmarks/fusion/fixtures/wmt26-terminology-handoff/README.md)

## Local 70B smoke

We froze two Firefox English→French UI strings that use the same product term. The only change between paired requests was a glossary entry from a separate menu-label file. For each string, a dense Llama 3.3 70B Instruct Q4_K_M generated a direct and a glossary-guided translation, alternating which arm went first. Temperature was zero, seed 1701, context 2,048 and the output limit 120 tokens. We sealed all four generations before reading the official French reference strings. All four request digests reproduced through the CLI. [Pinned English input strings](https://github.com/mozilla-l10n/firefox-l10n-source/blob/3a1edb37dd0238ea2805d12f858f2d49479530da/browser/browser/browser.ftl) · [French glossary entry](https://github.com/mozilla-l10n/firefox-l10n/blob/165ad3772786a8b311e09766e8dca6149edd9b74/fr/browser/browser/menubar.ftl) · [French reference strings](https://github.com/mozilla-l10n/firefox-l10n/blob/165ad3772786a8b311e09766e8dca6149edd9b74/fr/browser/browser/browser.ftl)

| Outcome | Direct | With glossary |
| --- | ---: | ---: |
| Official product term present | 0 / 2 | 2 / 2 |
| Entire reference matched after case, whitespace and NFC normalization | 0 / 2 | 1 / 2 |
| Original tags and attributes preserved on the message containing HTML | 1 / 1 | 1 / 1 |
| Native input / output tokens | 115 / 55 | 141 / 50 |

The source keys were `bookmarks-toolbar-empty-message` and the true branch of `bookmarks-tools-toolbar-visibility-menuitem`. The glossary key was `menu-bookmarks-toolbar.label` in `menubar.ftl`. In French Firefox the approved term for “Bookmarks Toolbar” is “Barre personnelle”. Both held-out references independently contain that term. The longer translation still differed from the official reference. This is a two-string terminology smoke with one model and one term; whole-translation human quality was not graded. The [Grammatist system study](https://aclanthology.org/2026.wmt-main.65/) evaluates a much broader dictionary and grammar workflow for two regional languages.

## Supply approved translation examples

Add an optional `examples` array to the request input. Each pair contains a `source` string in the input language and a `target` string in the output language. Use examples approved for this product and language pair. For example, a French→English request for “Ouvrir le carnet” could include this pair.

```json
{"source": "Fermer le carnet", "target": "Close the notebook"}
```

The `request` command ranks the pairs by BM25 on source words and overlapping Han character pairs and includes up to two positive matches as user and assistant turns. The actual source text and any applicable glossary stay in the final user turn. Set `maxExamples` to change the count or to zero to disable examples. With no matching example, the request goes directly from the system instruction to the actual source. Every selected example adds input tokens and travels to the chosen model.

On 3,313 fresh passages from two Spanish→Basque domains, the chosen examples contained 25.8% of annotated target-form occurrences. A matched rotation contained 6.1%. Published GPT and Claude workflows used their own example-conditioning methods. [Frontier comparison and retrieval benchmark](../benchmarks/fusion/fixtures/wmt26-terminology-handoff/BITEXT.md)

For a curated domain translation memory, set `exampleMode` to `"history"`. This includes complete examples in the supplied order, including pairs with no shared source words. The default budget is 80,000 Unicode code points across example sources and targets. Set `historyCharacterBudget` to override it or `maxExamples` to cap the pair count. Pairs too long for the remaining budget are skipped. The character limit covers the example texts only. Count model tokens separately when pricing a request.

On 11 wholly sample-free Basque documents the published GPT-5.6 Sol workflow with ordered examples gained 1.705 chrF2 over its shared unguided baseline. The four benchmark domain pools fit the default budget in full. [History, dictionary and hybrid comparison](../benchmarks/fusion/fixtures/wmt26-terminology-handoff/HISTORY.md)

### Choose relevant pairs from an oversized history

Set `exampleMode` to `"relevant-history"` when the approved examples exceed your pair or character limit. The caller scores examples against the current source, admits complete pairs that fit, and sends them in their original order. When all pairs fit, it sends the original history. The same `maxExamples` and `historyCharacterBudget` options apply.

```json
{"exampleMode": "relevant-history", "historyCharacterBudget": 80000}
```

Selection reads example sources and uses both sides to count characters. It scores word overlap with TF-IDF cosine similarity and uses adjacent Han characters to handle Chinese text without spaces. Input order breaks ties. On 53 Chinese→English reports, this mode put 522 more annotated English terms into the prompt than ordered packing and used about 3,288 fewer example characters per report. Translation quality for this exact selection has not been measured. [Paired coverage benchmark](../benchmarks/fusion/fixtures/wmt26-terminology-handoff/RELEVANCE.md)

### Fit the translation request into a Fusion adviser's context

For a request to `clawrouter/fusion`, set `adviserMaxInputChars` to the routing configuration's `maxInputChars` when the adviser should receive the same examples and translation instructions as the final model. The default Worker configuration uses 24,000 and the Worker supports up to 200,000. The field applies to retrieval and both history modes. This input fragment uses both limits.

```json
{"exampleMode": "relevant-history", "historyCharacterBudget": 80000, "adviserMaxInputChars": 24000}
```

The caller reserves space for the translation instruction, glossary, full source, and the two-character separator used by single-system advisers. It fills the remaining space with complete example pairs. The example character budget counts Unicode code points. The adviser budget counts UTF-16 code units to match the Worker. If the mandatory text alone exceeds the explicit adviser limit, the caller reports an error. The caller uses the limit locally when building messages; the gateway uses its own configured limit.

On 53 public finance reports, the 24,000-unit adviser projection kept 56 of 237 requested pairs at the 80,000-character example setting and dropped the translation instruction in every case. Setting the adviser limit on the caller kept the instruction and all 65 selected pairs. [Adviser context replay](../benchmarks/fusion/fixtures/wmt26-terminology-handoff/ADVISER.md)
