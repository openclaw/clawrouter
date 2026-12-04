import { type FormEvent, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import {
  playgroundResponseText,
  playgroundServicePreset,
  optionalNumber,
  routeKey,
  errorMessage,
} from "../domain";
import { initialPlaygroundTarget } from "../playground-initial-target";
import { playgroundConversation } from "../playground-draft";
import { resolveCatalogTarget, targetBlocker, targetForm, targetRequest, type CatalogTarget } from "../catalog-offers";
import { applyCatalogPlaygroundPreset, createPlaygroundTurn, exactPresetOffer } from "../ui-helpers";
import { playgroundRequest } from "../dashboard-fetch";
import type { CatalogModel } from "../domain";
import type { PlaygroundForm, PlaygroundTurn, ProviderAccess, ProviderReadiness, RouteCatalog } from "../ui-types";

interface PlaygroundDependencies {
  gatewayOrigin: string;
  demoMode: boolean;
  setStatus: (status: string) => void;
  targets: CatalogTarget[];
  catalogAvailable: boolean;
  catalogNotice: string;
  models: CatalogModel[];
  serviceRoutes: RouteCatalog["manifestProxy"];
  accessByProvider: Map<string, ProviderAccess>;
  providerReadiness: Record<string, ProviderReadiness>;
}

export interface PlaygroundDraftError {
  field: "composer" | "maxTokens" | "temperature";
  message: string;
}

function keepDraftError(error: PlaygroundDraftError | null, previous: PlaygroundForm, next: PlaygroundForm) {
  if (!error || next.mode !== previous.mode) return null;
  const field = error.field === "composer" ? (next.mode === "model" ? "prompt" : "servicePayload") : error.field;
  return previous[field] === next[field] ? error : null;
}

function payloadError(form: PlaygroundForm, cause: unknown): PlaygroundDraftError {
  if (form.mode === "service") {
    // Keep the parser's location when available, not engine-specific text that may echo the body.
    if (!(cause instanceof SyntaxError)) return { field: "composer", message: "Not sent. Simplify the JSON body and try again." };
    const location = /[(]line ([0-9]+) column ([0-9]+)[)]$/.exec(cause.message);
    return { field: "composer", message: location
      ? `Not sent. Check the JSON syntax at line ${location[1]}, column ${location[2]}.`
      : "Not sent. Enter valid JSON in the request body." };
  }
  // Use the same parser as playgroundPayload to distinguish the two numeric settings.
  try { optionalNumber(form.maxTokens); } catch {
    return { field: "maxTokens", message: "Not sent. Enter a non-negative whole number for Max tokens, such as 128." };
  }
  return { field: "temperature", message: "Not sent. Enter a number for Temperature." };
}

export function usePlayground({ gatewayOrigin, demoMode, setStatus, targets, catalogAvailable, catalogNotice, models, serviceRoutes, accessByProvider, providerReadiness }: PlaygroundDependencies) {
  const operationRef = useRef<{ controller: AbortController; followResult: boolean } | null>(null);
  const [running, setRunning] = useState(false);
  const [{ form, error, fresh, selection }, setDraft] = useState<{ form: PlaygroundForm; error: PlaygroundDraftError | null; fresh: boolean; selection: CatalogTarget | null }>(() => ({
    selection: null,
    fresh: true,
    form: {
      mode: "model",
      model: "",
      endpoint: "/v1/chat/completions",
      ...playgroundServicePreset(),
      system: "You are concise and useful.",
      prompt: "Say hello from ClawRouter in one short sentence.",
      maxTokens: "128",
      temperature: "",
    },
    error: null,
  }));
  const setForm = useCallback((update: SetStateAction<PlaygroundForm>) => {
    setDraft((current) => {
      const next = typeof update === "function" ? update(current.form) : update;
      return { ...current, form: next, error: keepDraftError(current.error, current.form, next), fresh: false };
    });
  }, []);
  function setError(error: PlaygroundDraftError | null) {
    setDraft((current) => ({ ...current, error }));
  }
  const [turns, setTurns] = useState<PlaygroundTurn[]>([]);
  const [selectedTurnId, setSelectedTurnId] = useState("");
  const [requestMode, setRequestMode] = useState<"json" | "curl">("json");
  const selected = resolveCatalogTarget(targets, selection);
  const selectedServiceRoute = (selected ?? selection)?.descriptor;
  const access = selection ? accessByProvider.get(selection.provider) : accessByProvider.size === 1 ? accessByProvider.values().next().value : undefined;
  const accessMessage = !catalogAvailable && !selection ? "Your access to this provider couldn’t be verified. You can keep editing your draft." :
    catalogAvailable && access && !access.allowed && (selection || (!fresh && !targets.length)) ? "Cloudflare Access identity is not granted this provider" : "";
  const availabilityBlocker = accessMessage || (!catalogAvailable ? catalogNotice : null)
    || (selection ? targetBlocker(targets, selection) : catalogNotice || targetBlocker(targets, null));
  const assess = () => selected ? targetRequest(selected, form, playgroundConversation(form, turns)) : null;
  let parameterBlocker: string | null = null;
  let advisory = selected?.offer.affordability === "request-dependent" ? "Availability depends on the final request and budget reservation." : "";
  if (selected && !availabilityBlocker) {
    try {
      // Prior turns do not affect editable parameter fields.
      const { assessment } = targetRequest(selected, form);
      parameterBlocker = assessment.conflicts.map(issue => issue.message).join(" ") || null;
      advisory = [advisory, ...assessment.unknown.map(issue => issue.message)].filter(Boolean).join(" ");
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes("differs from the selected offer")) parameterBlocker = cause.message;
      // The submit path owns recovery and focus for an unfinished JSON or numeric draft.
    }
  }
  const blocker = availabilityBlocker || parameterBlocker;
  function selectTarget(target: CatalogTarget | null) {
    setDraft(current => {
      let form = current.form;
      if (target && target.key !== current.selection?.key) {
        const preset = targetForm(current.form, target);
        form = applyCatalogPlaygroundPreset(current.form, preset, target.descriptor);
      }
      return { ...current, fresh: false, selection: target, error: null, form };
    });
  }

  useEffect(() => () => {
    const operation = operationRef.current;
    operationRef.current = null;
    operation?.controller.abort();
  }, []);

  useEffect(() => {
    if (!fresh) return;
    const target = initialPlaygroundTarget(models, serviceRoutes, accessByProvider, providerReadiness);
    if (!target) return;
    const provider = target.mode === "model" ? models.find(model => model.id === target.model)?.provider
      : serviceRoutes.find(route => routeKey(route) === target.serviceRoute)?.provider;
    const offer = provider ? exactPresetOffer(targets, provider, target) : null;
    if (offer) setDraft(current => current.fresh ? {
      ...current, fresh: false, selection: offer, form: targetForm(current.form, offer),
    } : current);
  }, [fresh, targets, accessByProvider, models, providerReadiness, serviceRoutes]);

  async function run(event: FormEvent) {
    event.preventDefault();
    if (operationRef.current) return;
    // The composer already shows the current access/readiness blocker.
    if (blocker || !selected) return;
    const prompt = form.mode === "model" ? form.prompt.trim() : form.servicePayload.trim();
    if (!prompt) {
      setError({ field: "composer", message: form.mode === "model" ? "Not sent. Enter a message." : "Not sent. Enter a JSON request body." });
      return;
    }
    const provider = selected.provider;
    const model = selected.offer.modelId ?? selected.offer.endpoint;
    const endpoint = selected.offer.route;
    let payload: unknown;
    let requestPreview: string;
    try {
      const request = assess();
      if (!request || request.assessment.conflicts.length) return;
      payload = request.payload;
      requestPreview = JSON.stringify(payload, null, 2);
    } catch (cause) {
      const issue = payloadError(form, cause);
      if (issue.field !== "composer") setSelectedTurnId(""); // Reveal the invalid setting.
      setError(issue);
      return;
    }

    const operation = { controller: new AbortController(), followResult: true };
    operationRef.current = operation;
    const startedAt = performance.now();
    setError(null);
    setRunning(true);
    try {
      setStatus("running playground");
      // Clear the submitted draft now; a later reply must not erase newly typed text.
      if (form.mode === "model") setForm((current) => ({ ...current, prompt: "" }));
      if (demoMode) {
        const raw = JSON.stringify(form.mode === "model"
          ? { provider, model, output: "Hello from ClawRouter demo mode." }
          : { provider, route: endpoint, output: "Service proxy demo response." }, null, 2);
        appendTurn({ prompt, raw, requestPreview, provider, model, endpoint, status: 200, startedAt, retention: "demo" });
        setStatus("playground ready");
        return;
      }
      const result = await playgroundRequest(gatewayOrigin, endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: operation.controller.signal,
      });
      if (operationRef.current !== operation) return;
      const responseError = result.ok ? undefined : playgroundResponseText(result.raw) || `Request failed with HTTP ${result.status}`;
      appendTurn({ prompt, raw: result.raw, requestPreview, provider, model, endpoint, status: result.status, startedAt, retention: result.retention, error: responseError });
      // The turn owns the full diagnostic; the console-wide status only needs the outcome.
      setStatus(result.ok ? "playground ready" : `Playground request failed (HTTP ${result.status}).`);
    } catch (caught) {
      if (operationRef.current !== operation) return;
      const message = errorMessage(caught);
      appendTurn({ prompt, raw: message, requestPreview, provider, model, endpoint, status: null, startedAt, retention: "unknown", error: message });
      setStatus("Playground request failed.");
    } finally {
      if (operationRef.current === operation) {
        operationRef.current = null;
        setRunning(false);
      }
    }
  }

  function appendTurn(input: {
    prompt: string;
    raw: string;
    requestPreview: string;
    provider: string;
    model: string;
    endpoint: string;
    status: number | null;
    startedAt: number;
    retention: string;
    error?: string;
  }) {
    const turn = createPlaygroundTurn({
      mode: form.mode,
      prompt: input.prompt,
      raw: input.raw,
      request: input.requestPreview,
      provider: input.provider,
      model: input.model,
      endpoint: input.endpoint,
      status: input.status,
      durationMs: Math.max(1, Math.round(performance.now() - input.startedAt)),
      retention: input.retention,
      error: input.error,
    });
    setTurns((current) => [...current, turn]);
    if (operationRef.current?.followResult) setSelectedTurnId(turn.id);
  }

  // The action matters even when the operator selects the already-active turn or side.
  function holdInspector() {
    if (operationRef.current) operationRef.current.followResult = false;
  }

  function resetConversation() {
    const operation = operationRef.current;
    // Invalidate before aborting: an old completion must not own the new chat.
    operationRef.current = null;
    operation?.controller.abort();
    setRunning(false);
    if (operation) setStatus("playground ready");
    setTurns([]);
    setSelectedTurnId("");
    setError(null);
    setForm((current) => ({ ...current, prompt: "" }));
  }

  return {
    form,
    setForm,
    turns,
    setTurns,
    selectedTurnId,
    setSelectedTurnId: (id: string) => { holdInspector(); setSelectedTurnId(id); },
    requestMode,
    setRequestMode: (mode: typeof requestMode) => { holdInspector(); setRequestMode(mode); },
    error,
    selection, selectTarget, blocker, advisory, assess,
    selectedServiceRoute,
    running,
    run,
    resetConversation,
  };
}
