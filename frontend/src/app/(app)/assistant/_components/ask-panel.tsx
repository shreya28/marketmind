"use client";

import { useMutation } from "@tanstack/react-query";
import { MessagesSquare, Send } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, Notice } from "@/components/ui/states";
import { api, errorMessage, fieldErrors } from "@/lib/api";
import type { AskResult } from "@/lib/types";

import { AnswerCard, type QaEntry } from "./answer-card";

export function AskPanel({ documentIds, hasDocuments }: { documentIds: number[]; hasDocuments: boolean }) {
  const [question, setQuestion] = React.useState("");
  const [history, setHistory] = React.useState<QaEntry[]>([]);

  const ask = useMutation({
    mutationFn: (q: string) =>
      api.post<AskResult>("/documents/ask", { question: q, document_ids: documentIds.length ? documentIds : null }),
    onSuccess: (result, q) => {
      setHistory((h) => [
        { id: `${Date.now()}`, question: q, askedAt: new Date().toISOString(), scope: documentIds.length, result },
        ...h,
      ]);
      setQuestion("");
    },
    onError: (err) => toast.error(`Couldn't answer: ${errorMessage(err)}`),
  });

  const trimmed = question.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < 3;
  const errors = fieldErrors(ask.error);
  const submit = () => { if (trimmed.length >= 3 && !ask.isPending) ask.mutate(trimmed); };

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="pt-4">
          <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-3">
            <Field
              label="Ask a question about your documents"
              htmlFor="ask-question"
              error={errors.question ?? (tooShort ? "Write at least 3 characters." : undefined)}
              hint="Press Ctrl + Enter to ask. Answers cite the passages they rely on."
            >
              <Textarea
                value={question}
                maxLength={1000}
                rows={3}
                placeholder="For example: what does the survey say about weekend footfall?"
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }}
              />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[14.5px] text-muted">
                {documentIds.length
                  ? `Searching ${documentIds.length} selected ${documentIds.length === 1 ? "document" : "documents"}.`
                  : "Searching every ready document in the library."}
              </p>
              <Button type="submit" disabled={trimmed.length < 3 || !hasDocuments} loading={ask.isPending}>
                <Send />Ask
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>

      {!hasDocuments && (
        <Notice>No document is ready to search yet. Questions open up once at least one document has been indexed.</Notice>
      )}

      {ask.isPending && (
        <Card className="space-y-3 p-5" aria-live="polite">
          <p className="text-[15px] text-muted">Searching the documents and drafting a cited answer…</p>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </Card>
      )}

      {history.length === 0 && !ask.isPending ? (
        <Card className="px-5 py-12">
          <EmptyState icon={MessagesSquare} title="No questions yet">
            Ask about anything in the uploaded documents. Each answer shows which passages it came from and says plainly
            when the documents do not cover the question. History is kept only in this browser tab.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-4">
          {history.map((e) => <AnswerCard key={e.id} entry={e} />)}
          {history.length > 1 && (
            <div className="flex justify-center">
              <Button variant="ghost" size="sm" onClick={() => setHistory([])}>Clear this session’s history</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
