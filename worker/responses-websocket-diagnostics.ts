import type { ResponsesCloseCause } from "./responses-websocket-session.ts";

export type ResponsesProtocolReason = "frame_type" | "frame_size" | "invalid_json" | "invalid_frame" | "invalid_control_ack" | "invalid_response_identity" | "unowned_response" | "missing_response_start" | "response_id_changed" | "unowned_terminal";
type ErrorCloseCheck = "unscoped_error" | "missing_owner" | "terminal_owner" | "interrupt_ambiguous" | "conflicting_identity";
export interface ResponsesFailureDetails {
  closeCheck?: ErrorCloseCheck;
  protocolReason?: ResponsesProtocolReason;
  upstreamCloseCode?: number;
  upstreamSignal?: "close" | "error" | "error_frame";
  errorCode?: unknown;
  errorStatus?: unknown;
}
export interface ResponsesFailureObservation {
  close_check?: ErrorCloseCheck;
  request_id: string;
  outcome: Exclude<ResponsesCloseCause, "client_disconnect"> | "failed" | "error";
  protocol_reason: ResponsesProtocolReason | null;
  upstream_close_code: number | null;
  upstream_signal: "close" | "error" | "error_frame" | null;
  error_code: string | null;
  error_status: number | null;
  sent: boolean;
  execution_started: boolean;
}

// Fixed vocabulary only: an upstream code is still arbitrary response content.
// Missing/unknown codes remain distinct; messages and close reasons never enter logs.
const errorCodes = new Set(["unsupported_native_inflight_message", "unsupported_native_response_reference", "server_error", "internal_error", "rate_limit_exceeded", "insufficient_quota", "invalid_api_key", "context_length_exceeded", "model_not_found", "invalid_request_error", "upstream_upgrade_failed", "provider_unavailable", "accounting_unavailable", "continuation_unavailable", "pricing_required", "response_timeout", "unsupported_event", "previous_response_not_found", "websocket_connection_limit_reached", "server_overloaded"]);
export function responsesFailureObservation(requestId: string, outcome: ResponsesFailureObservation["outcome"], terminal: Record<string, unknown> | null, sent: boolean, executionStarted: boolean, details?: ResponsesFailureDetails): ResponsesFailureObservation {
  const response = terminal?.response as Record<string, unknown> | undefined;
  const error = (terminal?.error ?? response?.error) as Record<string, unknown> | undefined;
  const code = details?.errorCode ?? error?.code, status = details?.errorStatus ?? terminal?.status;
  const closeCode = details?.upstreamCloseCode;
  return {
    request_id: requestId, outcome,
    ...(details?.closeCheck ? { close_check: details.closeCheck } : {}),
    protocol_reason: details?.protocolReason ?? null,
    upstream_close_code: typeof closeCode === "number" && Number.isInteger(closeCode) && closeCode >= 1000 && closeCode <= 4999 ? closeCode : null,
    upstream_signal: details?.upstreamSignal ?? null,
    error_code: code == null ? null : typeof code === "string" && errorCodes.has(code) ? code : "other",
    error_status: typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
    sent, execution_started: executionStarted,
  };
}
