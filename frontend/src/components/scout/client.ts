/**
 * Talking to /api/v1/scout. The chat reply is NDJSON, read as it streams; one event per line.
 * Text from the server is shown as text only; actions are re-validated in the browser before they run.
 */
import { api, ApiError } from "@/lib/api";

export type AiLabel = "cloud" | "local" | "offline";

export interface Fact { label: string; value: string; source: string; evidence: string; link: string | null; as_of: string }

export type ScoutEvent =
  | { type: "meta"; label: AiLabel; provider: string | null }
  | { type: "say"; text: string }
  | { type: "action"; action: unknown }
  | { type: "suggest"; action: unknown }
  | { type: "delta"; text: string }
  | { type: "facts"; facts: Fact[] }
  | { type: "done" };

export interface ScoutStatus { enabled: boolean; label: AiLabel; order: string[]; modules: string[] }

export interface HistoryItem { role: "user" | "assistant"; text: string; label?: AiLabel }

export const getStatus = () => api.get<ScoutStatus>("/scout/status");

/** Record an action with the server (validated and audit-logged there) before it runs. */
export const confirmAction = (action: unknown, source: "chat" | "tour" | "ui") =>
  api.post<{ action: unknown }>("/scout/actions", { action, source });

export async function* streamChat(
  body: { question: string; page?: string; region_id?: number; history: HistoryItem[] },
  signal?: AbortSignal,
): AsyncGenerator<ScoutEvent> {
  const res = await fetch("/api/v1/scout/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-mm-csrf": "1" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = `Scout couldn't answer (${res.status}).`;
    let code = "http_error";
    try {
      const j = (await res.json()) as { error?: { code: string; message: string } };
      if (j.error) ({ code, message: msg } = j.error);
    } catch {
      // Not JSON: keep the generic message.
    }
    throw new ApiError(res.status, code, msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        yield JSON.parse(line) as ScoutEvent;
      } catch {
        // A malformed line is skipped rather than shown.
      }
    }
  }
  if (buf.trim()) {
    try {
      yield JSON.parse(buf) as ScoutEvent;
    } catch {
      // Ignore a trailing fragment.
    }
  }
}
