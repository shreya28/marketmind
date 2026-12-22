"use client";

import { useQuery } from "@tanstack/react-query";
import { Bot, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { ErrorState, Notice } from "@/components/ui/states";
import { api } from "@/lib/api";
import type { AIStatus } from "@/lib/types";

/** chat_backend is "ollama:<model>", "external:<model>" or "deterministic" (backend/app/rag/llm.py). */
function describeChat(backend: string): { label: string; model: string | null; tone: "success" | "primary" | "warning"; note: string } {
  const [kind, ...rest] = backend.split(":");
  const model = rest.join(":") || null;
  if (kind === "ollama") {
    return { label: "Local model (Ollama)", model, tone: "success", note: "Prompts and documents stay on this server's machine." };
  }
  if (kind === "external") {
    return {
      label: "External provider", model, tone: "primary",
      note: "Prompts, including document excerpts used to answer questions, are sent to the configured provider. Check its data-handling terms before uploading sensitive documents.",
    };
  }
  return {
    label: "No language model", model: null, tone: "warning",
    note: "Answers and summaries use deterministic templates and extractive quotes from your documents. Nothing is sent to a model.",
  };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[200px_1fr] sm:gap-4">
      <dt className="text-[15px] text-muted">{label}</dt>
      <dd className="min-w-0 text-[15.5px] text-ink">{children}</dd>
    </div>
  );
}

export function AiStatusCard() {
  const q = useQuery({ queryKey: ["ai-status"], queryFn: () => api.get<AIStatus>("/ai/status") });
  const d = q.data;
  const chat = d ? describeChat(d.chat_backend) : null;

  return (
    <Card>
      <CardHeader title="AI configuration" icon={<Bot />} description="Which model the assistant and agents are using right now. Read-only."
        action={<Button variant="ghost" size="sm" onClick={() => q.refetch()} loading={q.isFetching && !q.isLoading}><RefreshCw />Check again</Button>} />
      <CardBody>
        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d || !chat ? <Skeleton className="h-48" /> : (
          <>
            <dl className="divide-y divide-line">
              <Row label="Chat and analysis">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={chat.tone}>{chat.label}</Badge>
                  {chat.model && <code className="font-mono text-[14.5px] text-ink-2">{chat.model}</code>}
                </span>
                <p className="mt-1 text-[14.5px] leading-5 text-muted">{chat.note}</p>
              </Row>
              <Row label="Document search embeddings">
                <code className="font-mono text-[14.5px] text-ink-2">{d.embedding_backend}</code>
                <p className="mt-1 text-[14.5px] leading-5 text-muted">
                  {d.embedding_backend.startsWith("ollama:")
                    ? "Semantic search with a local embedding model."
                    : "Keyword (lexical) matching, because no embedding model is reachable."}
                </p>
              </Row>
              <Row label="Ollama address"><code className="font-mono text-[14.5px] break-all text-ink-2">{d.ollama_url}</code></Row>
              <Row label="Installed Ollama models">
                {d.ollama_models.length ? (
                  <span className="flex flex-wrap gap-1.5">{d.ollama_models.map((m) => <Badge key={m} tone="outline">{m}</Badge>)}</span>
                ) : <span className="text-ink-2">None found. Ollama is not running at this address, or no models are pulled.</span>}
              </Row>
              <Row label="External provider">
                {d.external_provider_configured ? <Badge tone="primary">Configured</Badge> : <Badge>Not configured</Badge>}
              </Row>
              <Row label="Fallback"><span className="text-ink-2">{d.fallback}</span></Row>
            </dl>
            <Notice className="mt-4">
              Model settings and any provider API keys are set by an administrator in the server&apos;s <code className="font-mono">.env</code> file
              and take effect after the API restarts. Keys are never shown in the app or sent to the browser.
            </Notice>
          </>
        )}
      </CardBody>
    </Card>
  );
}
