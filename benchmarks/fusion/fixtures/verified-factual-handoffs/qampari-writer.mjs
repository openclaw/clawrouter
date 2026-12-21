import { readFileSync } from "node:fs";
import { buildAggregatorBody } from "../../../../worker/fusion-writer.ts";

const requests = JSON.parse(readFileSync(0, "utf8"));
const bodies = requests.map(({ model, messages, limit, proposals }) =>
  buildAggregatorBody(
    { messages, max_tokens: limit, response_format: { type: "json_object" } },
    { aggregatorModel: model },
    proposals,
    "ollama",
  ),
);
process.stdout.write(JSON.stringify(bodies));
