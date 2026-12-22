"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, FileText, Library, Trash2, Upload } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Skeleton, Spinner, Tooltip } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { api, errorMessage } from "@/lib/api";
import { num, relative } from "@/lib/format";
import type { DocumentItem } from "@/lib/types";
import { cn } from "@/lib/utils";

import { ACCEPTED, bytes, embeddingLabel } from "./labels";

function StatusBadge({ status }: { status: DocumentItem["status"] }) {
  if (status === "ready") return <Badge tone="success"><CircleCheck />Ready</Badge>;
  if (status === "failed") return <Badge tone="danger"><CircleAlert />Failed</Badge>;
  return <Badge tone="warning"><Spinner className="size-3 border-[1.5px]" />Processing</Badge>;
}

export function DocumentLibrary({
  selected, onSelectedChange,
}: { selected: number[]; onSelectedChange: (ids: number[]) => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const [file, setFile] = React.useState<File | null>(null);
  const [title, setTitle] = React.useState("");
  const [toDelete, setToDelete] = React.useState<DocumentItem | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const docs = useQuery({
    queryKey: ["documents"],
    queryFn: () => api.get<DocumentItem[]>("/documents"),
    refetchInterval: (q) => (q.state.data?.some((d) => d.status === "processing") ? 2500 : false),
  });

  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append("file", file!);
      if (title.trim()) form.append("title", title.trim());
      return api.upload<DocumentItem>("/documents", form);
    },
    onSuccess: (d) => {
      if (d.status === "failed") toast.error(`${d.title} was uploaded but could not be read: ${d.error ?? "unknown error"}`);
      else toast.success(`${d.title} added (${num(d.chunk_count)} passages)`);
      setFile(null);
      setTitle("");
      if (fileRef.current) fileRef.current.value = "";
      qc.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (err) => toast.error(`Couldn't upload: ${errorMessage(err)}`),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.del<void>(`/documents/${id}`),
    onSuccess: (_, id) => {
      toast.success("Document deleted");
      onSelectedChange(selected.filter((x) => x !== id));
      setToDelete(null);
      qc.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (err) => toast.error(`Couldn't delete: ${errorMessage(err)}`),
  });

  const list = docs.data ?? [];
  const toggle = (id: number) =>
    onSelectedChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <Card className="flex flex-col">
      <CardHeader
        icon={<Library />}
        title="Document library"
        description="Answers are drawn only from documents here. Tick documents to limit a question to them."
      />

      {can("analyst") && (
        <CardBody className="border-b border-line">
          <form
            className="space-y-3"
            onSubmit={(e) => { e.preventDefault(); if (file) upload.mutate(); }}
          >
            <Field
              label="Add a document"
              htmlFor="doc-file"
              hint={`Accepted: PDF, DOCX, TXT, CSV or XLSX (${ACCEPTED.join(", ")}). The server sets the size limit, normally 20 MB.`}
            >
              <Input
                ref={fileRef}
                type="file"
                accept={ACCEPTED.join(",")}
                className="h-auto py-1.5 file:mr-3 file:rounded-[8px] file:border-0 file:bg-primary-soft file:px-3 file:py-1 file:text-[15px] file:font-medium file:text-primary"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </Field>
            {file && (
              <Field label="Title" htmlFor="doc-title" hint="Optional. Defaults to the file name.">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              </Field>
            )}
            <Button type="submit" size="sm" disabled={!file} loading={upload.isPending}>
              <Upload />{upload.isPending ? "Reading and indexing" : "Upload document"}
            </Button>
          </form>
        </CardBody>
      )}

      <div className="min-h-40 flex-1">
        {docs.isError ? (
          <div className="p-5"><ErrorState error={docs.error} onRetry={() => docs.refetch()} /></div>
        ) : docs.isLoading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}
          </div>
        ) : list.length === 0 ? (
          <div className="px-5 py-10">
            <EmptyState icon={FileText} title="No documents yet">
              {can("analyst")
                ? "Upload a report, survey or price list above. Once it is indexed you can ask questions about it."
                : "An analyst needs to upload documents before questions can be answered."}
            </EmptyState>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((d) => (
              <li key={d.id} className={cn("flex gap-3 px-5 py-3", selected.includes(d.id) && "bg-primary-soft/40")}>
                <input
                  type="checkbox"
                  className="mt-1 size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed"
                  aria-label={`Limit questions to ${d.title}`}
                  checked={selected.includes(d.id)}
                  disabled={d.status !== "ready"}
                  onChange={() => toggle(d.id)}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <p className="min-w-0 flex-1 truncate text-[15.5px] font-medium text-ink" title={d.title}>{d.title}</p>
                    <StatusBadge status={d.status} />
                  </div>
                  <p className="mt-0.5 truncate text-[14px] text-muted" title={d.filename}>
                    {d.filename}, {bytes(d.size_bytes)}, added {relative(d.created_at)}
                  </p>
                  {d.status === "ready" && (
                    <p className="mt-0.5 text-[14px] text-muted">
                      {num(d.chunk_count)} passages{d.page_count ? ` from ${num(d.page_count)} pages` : ""}.{" "}
                      <Tooltip content="The model used to turn passages into vectors for search.">
                        <span className="cursor-help underline decoration-dotted underline-offset-2">{embeddingLabel(d.embedding_model)}</span>
                      </Tooltip>
                    </p>
                  )}
                  {d.status === "failed" && d.error && (
                    <p className="mt-1 text-[14px] leading-5 text-danger">{d.error}</p>
                  )}
                </div>
                {can("analyst") && (
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${d.title}`} onClick={() => setToDelete(d)}>
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {selected.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-2.5 text-[14.5px] text-muted">
          Questions limited to {selected.length} {selected.length === 1 ? "document" : "documents"}.
          <Button variant="ghost" size="sm" onClick={() => onSelectedChange([])}>Search all</Button>
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this document?"
        description={
          <>
            <p><span className="font-medium text-ink">{toDelete?.title}</span> and its {num(toDelete?.chunk_count ?? 0)} indexed passages will be removed. It will no longer be used to answer questions.</p>
            <p className="mt-2">This cannot be undone. The deletion is recorded in the audit log.</p>
          </>
        }
        confirmLabel="Delete document"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </Card>
  );
}
