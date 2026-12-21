/** Plain-language labels for the RAG backends reported by /ai/status and /documents/ask. */

export function chatBackendLabel(backend: string | null | undefined): string {
  if (!backend) return "Unknown";
  if (backend.startsWith("ollama:")) return `Local model via Ollama (${backend.slice(7)})`;
  if (backend.startsWith("external:")) return `External model (${backend.slice(9)})`;
  if (backend === "deterministic") return "Deterministic fallback, no language model";
  if (backend === "extractive") return "Extractive fallback: quoted sentences, no language model";
  if (backend === "none") return "Not run: no passage matched";
  return backend;
}

export function embeddingLabel(model: string | null | undefined): string {
  if (!model) return "Not recorded";
  if (model.startsWith("ollama:")) return `Local embeddings via Ollama (${model.slice(7)})`;
  if (model.startsWith("lexical")) return "Lexical hashing fallback";
  return model;
}

/** True when a language model wrote the text (as opposed to a template or quoted extract). */
export function isGenerated(backend: string | null | undefined): boolean {
  return !!backend && (backend.startsWith("ollama:") || backend.startsWith("external:"));
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export const ACCEPTED = [".pdf", ".docx", ".txt", ".csv", ".xlsx"];
