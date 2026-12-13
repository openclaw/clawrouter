export type ProviderReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export type ParameterSupport = "supported" | "unsupported" | "requires_reasoning_none";

export interface ModelRequestParameters {
  sources: string[];
  checkedAt: string;
  defaultReasoningEffort?: ProviderReasoningEffort;
  persistentReasoningDeadline?: "24h";
  temperature?: ParameterSupport;
  topP?: ParameterSupport;
  logprobs?: ParameterSupport;
  toolCalling?: ParameterSupport;
}
