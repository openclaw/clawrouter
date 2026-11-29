// Preserve the textarea's literal lines in the editor. Only the topology and
// outgoing requests use model IDs; an unfinished line is not an adviser.
export function parseFusionAdviserDraft(lines: string[]) {
  const ids = [...new Set(lines.flatMap(line => line.split(",")).map(id => id.trim()).filter(Boolean))];
  const limit = 4;
  return {
    models: ids.slice(0, limit),
    error: ids.length > limit ? "Remove adviser models until four or fewer remain, then check or save." : "",
  };
}
