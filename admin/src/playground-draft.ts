import type { PlaygroundForm, PlaygroundTurn } from "./ui-types";

/** A model follow-up carries successful model exchanges; service requests stand alone. */
export function playgroundConversation(form: PlaygroundForm, turns: PlaygroundTurn[]) {
  return form.mode === "model"
    ? turns.filter((turn) => turn.mode === "model" && !turn.error).flatMap((turn) => [
      { role: "user" as const, content: turn.prompt },
      { role: "assistant" as const, content: turn.response },
    ])
    : [];
}
