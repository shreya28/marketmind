"use client";

import { useQuery } from "@tanstack/react-query";
import { Cpu, Database } from "lucide-react";
import * as React from "react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { InfoTip, Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import type { AIStatus, DocumentItem } from "@/lib/types";

import { AskPanel } from "./_components/ask-panel";
import { DocumentLibrary } from "./_components/document-library";
import { chatBackendLabel, embeddingLabel } from "./_components/labels";

function AiStatusLine() {
  const q = useQuery({ queryKey: ["ai-status"], queryFn: () => api.get<AIStatus>("/ai/status"), staleTime: 60_000 });
  if (q.isLoading) return <Skeleton className="h-5 w-80" />;
  if (q.isError || !q.data) {
    return <span className="text-[12.5px] text-muted">AI status unavailable. Answers fall back to quoted passages if no model responds.</span>;
  }
  const s = q.data;
  return (
    <>
      <Badge tone="outline" className="max-w-full whitespace-normal"><Cpu />Answers: {chatBackendLabel(s.chat_backend)}</Badge>
      <Badge tone="outline" className="max-w-full whitespace-normal"><Database />Search: {embeddingLabel(s.embedding_backend)}</Badge>
      <InfoTip label="About the AI backends">{s.fallback}</InfoTip>
    </>
  );
}

export default function AssistantPage() {
  const [selected, setSelected] = React.useState<number[]>([]);
  // Shares the cache entry (and its polling) with the library.
  const docs = useQuery({ queryKey: ["documents"], queryFn: () => api.get<DocumentItem[]>("/documents") });
  const hasReady = (docs.data ?? []).some((d) => d.status === "ready");

  return (
    <>
      <PageHeader
        title="AI research assistant"
        description="Ask questions of your own reports, surveys and price lists. Answers cite the passages they use, and say so when the documents do not cover the question."
        meta={<AiStatusLine />}
      />
      <div className="grid items-start gap-4 xl:grid-cols-[380px_1fr]">
        <div className="xl:sticky xl:top-4" data-scout-panel="assistant.library">
          <DocumentLibrary selected={selected} onSelectedChange={setSelected} />
        </div>
        <div className="min-w-0" data-scout-panel="assistant.ask">
          <AskPanel documentIds={selected} hasDocuments={docs.isLoading || docs.isError || hasReady} />
        </div>
      </div>
    </>
  );
}
