const observations = [];
const accounts = new Map([
  ["Bearer fixture-upstream-key", "single"],
  ["Bearer fixture-account-a", "a"],
  ["Bearer fixture-account-b", "b"],
]);
let plan;

export function patchSucceeded(input) {
  const result = input.find(item => item.type === "custom_tool_call_output" && item.call_id === "call_patch")?.output;
  return typeof result === "string" && result.startsWith("Exit code: 0\n") &&
    result.endsWith("\nOutput:\nSuccess. Updated the following files:\nA result.txt\n");
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (!plan && request.url === "https://example.test/plan" && request.method === "POST") {
      plan = await request.json();
      return new Response(null, { status: 204 });
    }
    if (pathname === "/observations") return Response.json(observations);
    const index = observations.length;
    if (request.method !== "POST" || pathname !== "/v1/responses" || !plan?.items[index]) {
      return new Response(null, { status: 400 });
    }
    const { input, model } = await request.json();
    const read = input.find(item => item.type === "function_call_output" && item.call_id === "call_read");
    const output = JSON.stringify(read?.output ?? "");
    observations.push({
      account: accounts.get(request.headers.get("authorization")) ?? "unknown",
      developer: input.some(item => item.role === "developer" && JSON.stringify(item).includes(plan.developer)),
      read: output.includes(plan.marker),
      unsupported: /unsupported|not supported/i.test(output),
      patch: patchSucceeded(input),
    });
    const item = plan.items[index];
    const response = {
      id: "resp_task_" + index, object: "response", status: "completed", model, service_tier: "default", output: [item],
      usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7, input_tokens_details: { cached_tokens: 0 } },
    };
    const frames = [
      { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response },
    ];
    const stream = frames.map(frame => "event: " + frame.type + "\ndata: " + JSON.stringify(frame) + "\n\n").join("");
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  },
};
