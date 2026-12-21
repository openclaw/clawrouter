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
