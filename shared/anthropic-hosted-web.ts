import type { CompiledEndpoint, CompiledModel, CompiledProvider, ToolPricing } from "./provider-snapshot.ts";

const sourcesByTool = {
  web_search: "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool",
  web_fetch: "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool",
};

export type ClaudeWebTool = keyof typeof sourcesByTool;

export function qualifiedAnthropicWebTool(provider: CompiledProvider, model: CompiledModel, endpoint: CompiledEndpoint, tool: ClaudeWebTool): boolean {
  const sources = model.nativeCapabilities?.endpoints.messages?.sources;
  if (provider.id !== "anthropic" || endpoint.id !== "messages" || !Array.isArray(sources) || !sources.some(url => url === sourcesByTool[tool])) return false;
  const capabilities = provider.capabilities.filter(capability => capability.endpoint === endpoint.id);
  return provider.base_urls.default === "https://api.anthropic.com"
    && Object.values(provider.base_urls).every(url => url === provider.base_urls.default)
    && model.id === `anthropic/${model.upstream}` && model.availability?.status !== "upstream_alias" && model.capabilities.includes("llm.messages")
    && endpoint.path === "/v1/messages" && endpoint.method === "POST"
    && endpoint.methods.length === 1 && endpoint.methods[0] === "POST" && capabilities.length === 1 && capabilities[0].id === "llm.messages"
    && endpoint.request_format === "anthropic.messages" && endpoint.response_format === "anthropic.messages" && endpoint.streaming === "sse"
    && !endpoint.upstreamPath && !endpoint.websocket && !endpoint.lifecycle && !endpoint.responsesLifecycle && !endpoint.requestPricing
    && !endpoint.path_params.length && !Object.keys(endpoint.query).length;
}

export function qualifiedAnthropicSearchTariff(card: ToolPricing | undefined): boolean {
  return card?.version === "anthropic-web-search-2026-10-21" && card.effectiveAt === "2026-10-21"
    && card.source === sourcesByTool.web_search + "#usage-and-pricing" && card.webSearchMicrosPerCall === 10_000;
}
