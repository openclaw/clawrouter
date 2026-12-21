# Ask several questions about a chart

The chart reader gives a vision model the original image, a machine-extracted table, and your question. All questions sent through one reader share one successful extraction. This is useful for a dashboard or report where several questions refer to the same chart.

Use a stable image URL or an image data URL accepted by both vision models. Set the gateway's OpenAI-compatible base URL (including `/v1`) and choose two configured vision-capable model IDs. The extractor sees the image before any question is sent. The answer model sees the image on every request.

```js
import OpenAI from 'openai';
import { createChartReader } from './scripts/fusion-chart-reader.mjs';

const client = new OpenAI({
  baseURL: process.env.CLAWROUTER_BASE_URL,
  apiKey: process.env.CLAWROUTER_API_KEY,
});
const complete = body => client.chat.completions.create(body);
const ask = createChartReader({
  imageUrl: process.env.CHART_IMAGE_URL,
  extractorModel: process.env.CHART_EXTRACTOR_MODEL,
  model: process.env.CHART_ANSWER_MODEL,
  complete,
});

const [peak, units] = await Promise.all([
  ask('Which month had the highest revenue?'),
  ask('In what units is revenue reported?'),
]);
```

Each result is the original answer-model completion, including its usage. To account for the whole workflow, record usage for each invocation of `complete`, including the extractor. Two concurrent questions normally result in one extraction and two answers. Create a new reader for a changed image. A failed or truncated extraction rejects the question and can be retried by asking again. Once an extraction succeeds, a failed answer leaves the table available to that reader.

For a dedicated plot-to-table model such as DePlot, supply `extractTable: async imageUrl => …` returning the table string. For an already extracted table, pass `table` directly. Use only one table source. Omit the table options for an image-only reader or a panel scout without a table. To inspect or submit a request with your own transport, import `chartTableRequest({ model, imageUrl })` or `chartQuestionRequest({ model, imageUrl, table, question })`.

The published paired experiment used DePlot and the same LLaVA 13B vision reader on both arms. Adding its table produced 93 more correct answers on 1,680 binary questions about synthetic charts. Among two larger readers, image-only Qwen 72B outscored the panel using table-assisted LLaVA to break disagreements by four individual answers. An OpenAI-compatible vision extractor is another implementation; its quality needs measuring on your chart distribution. [Source experiment and controls](https://github.com/openclaw/clawrouter/blob/774ab6dc10f15cc3cbbb403aafb8c853af263337/benchmarks/fusion/fixtures/chartbench-extracted-tables/README.md)

## Locate the relevant panels for a question

Set `scoutModel` to ask a second vision model which panels, series and units to inspect. The scout gets the original figure and the current question. The answer model gets the scout's notes, the same figure and the same question. You can set both roles to the same model for a comparison.

```js
const askWithScout = createChartReader({
  imageUrl: process.env.CHART_IMAGE_URL,
  scoutModel: process.env.CHART_SCOUT_MODEL,
  model: process.env.CHART_ANSWER_MODEL,
  complete,
});
const result = await askWithScout('Which series grows fastest in the validation panel?');
```

Each call to `askWithScout` uses one scout request and one answer request. When a table source is also configured, the reader obtains the shared table before scouting and includes it in the final request only. Scout notes belong to a single call, including during concurrent questions. A failed, blank or truncated scout response rejects that call before the answer model runs. Asking again repeats the scout. To supply existing notes or inspect the two requests separately, use `chartPanelRequest({ model, imageUrl, question })` and `chartQuestionRequest({ model, imageUrl, question, panelNotes })`.

PolyChartQA found that asking Claude 3.7 Sonnet to describe the panels, reason and verify improved accuracy on human-written questions. GPT-4.1 tied its single-call reasoning baseline. That study used a three-stage workflow. This two-call handoff still needs a paired answer-quality evaluation. [PolyChartQA, Table 4](https://arxiv.org/html/2604.21344#S6.T4)

## Choose one reader for a known chart field

If your application knows that a question asks for a title, legend or tick count, it can supply that field when asking. Fit the mapping once using previously graded examples for the model versions that will serve requests. Each example needs a field and a score of zero or one for every model on the same question.

```js
import { createChartReader, fitChartFieldProfile } from './scripts/fusion-chart-reader.mjs';

const profile = fitChartFieldProfile(modelIds, calibrationExamples);
const ask = createChartReader({ ...profile, imageUrl, complete });
const result = await ask('Which series appear in the legend?', { field: 'legend' });
```

Choose the fallback reader first in `modelIds`. Ties follow the given model order. An unknown or omitted field uses the fallback. The profile is JSON-serializable and stores the actual model ID for each field. The default direct reader makes one model call per question. Optional scout or table requests are billed separately. Use stable deployment IDs and recalibrate when their underlying models change.

In an archived comparison on published chart questions, calibration on other papers gained 75 correct descriptive answers at one call per question. Applying the same role assignments to an older model pool lost 199 versus its strongest reader. [Benchmark, call counts and transfer controls](../benchmarks/fusion/fixtures/charxiv-frontier-consensus/field-routing.md)

For graders that award partial credit, pass `{ allowPartialCredit: true }` as the third argument to `fitChartFieldProfile`. Give each model its native score between zero and one on every calibration question. This selects the reader with the highest total credit for each field. On MEGA-Bench's held-out chart questions, keeping fractional scores earned 74.72%, compared with 70.13% for fitting on perfect answers alone. The strongest fixed reader earned 74.91%. [Independent transfer benchmark](../benchmarks/fusion/fixtures/mega-chart-transfer/README.md)

## Combine three numeric estimates

Use this opt-in helper for a question asking for a single number in specified units. Supply the model IDs in call order. The first two readers see the same chart in parallel. A disagreement or missing number triggers the third. Read `value` for the median estimate and `observations` for each completed call, parsed value and original response (including usage).

```js
import { readNumericChart } from './scripts/fusion-numeric-chart.mjs';

const { value, observations } = await readNumericChart({
  models: [firstModel, secondModel, thirdModel],
  imageUrl,
  question: 'Estimate average relative humidity as a fraction between zero and one.',
  complete,
});
```

A refusal, truncated turn, or malformed number abstains. An all-abstaining panel returns `value: null`. Transport errors reject the operation. Record provider usage in your transport if you need accounting on failures. The conditional median gained about two points over the strongest fixed reader on two archived model pools and lost on both reserved slices. [Benchmark and call costs](../benchmarks/fusion/fixtures/mega-chart-transfer/numeric.md)

## Decide whether an estimate reaches a threshold

Use `readChartThreshold` when the application needs a yes/no decision. Give the question and cutoff in the same units. The readers still estimate a number independently. If the first two numbers are both at or above the cutoff, or both below it, the third cannot change which side contains the median.

```js
import { readChartThreshold } from './scripts/fusion-numeric-chart.mjs';

const { atOrAbove, observations } = await readChartThreshold({
  models: [firstModel, secondModel, thirdModel],
  imageUrl,
  question: 'Estimate average relative humidity as a fraction between zero and one.',
  threshold: 0.7,
  complete,
});
```

`atOrAbove` includes equality. A split or an abstention requests the third estimate. If only two numbers are usable, their midpoint determines the result; one number stands alone and three abstentions return `null`. Each observation includes the original response and its usage. Transport failures reject the operation. For an application that already makes its own scalar requests, call `readNumericThreshold({ models, threshold, read })` from the same module. Its `read(model)` callback returns a non-streaming Chat Completions response containing a number in the agreed units.

Across two panels on the same 17 chart alerts, the helper preserved every full-panel decision using 71 of 102 possible calls. [Chart alert replay](../benchmarks/fusion/fixtures/mega-chart-transfer/threshold.md)

## Keep a number within a specified distance of the full panel

When the application can tolerate a numeric difference in known units, pass `maxPanelDeviation` to `readNumericChart`. With two usable answers, the possible full-panel medians lie between them. The reader returns their midpoint early only when both endpoints are within the specified distance of that midpoint, using JavaScript number arithmetic. A wider spread or an abstention triggers the third reader.

```js
const { value, observations } = await readNumericChart({
  models, imageUrl, complete,
  question: 'Estimate relative humidity as a fraction between zero and one.',
  maxPanelDeviation: 0.005,
});
```

Here the returned number can differ from the three-reader median by at most 0.005, or half a percentage point of humidity. Chart-reading errors can be larger. Omitting the option uses zero tolerance. For existing scalar transports, `readNumericEstimate({ models, read, maxPanelDeviation })` takes the same non-streaming `read(model)` callback as the decision helper. [Chart quality and call counts](../benchmarks/fusion/fixtures/mega-chart-transfer/bounded.md)
