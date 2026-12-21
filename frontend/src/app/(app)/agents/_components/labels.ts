/** Plain-language label for the chat backend string the API reports (ollama:<m>, external:<m>, deterministic). */
export function chatLabel(backend: string | null | undefined): string {
  if (!backend) return "no language model";
  if (backend.startsWith("ollama:")) return `a local model via Ollama (${backend.slice(7)})`;
  if (backend.startsWith("external:")) return `an external model (${backend.slice(9)})`;
  if (backend === "deterministic") return "deterministic templates (no language model reachable)";
  return backend;
}
