"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight, ScrollText } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api } from "@/lib/api";
import { dateTime, num } from "@/lib/format";
import type { AuditEntry, Page } from "@/lib/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;

/** Action prefixes recorded by the backend (audit.record calls). The API filters with "starts with". */
const ACTION_FILTERS = [
  { value: "", label: "All actions" },
  { value: "auth.", label: "Sign-ins and sign-outs" },
  { value: "auth.login_failed", label: "Failed sign-ins" },
  { value: "user.", label: "User management" },
  { value: "report.", label: "Reports" },
  { value: "pipeline.", label: "Pipelines" },
  { value: "db.", label: "Database maintenance" },
  { value: "approval.", label: "Approvals" },
  { value: "document.", label: "Documents" },
  { value: "ml.", label: "Model training" },
  { value: "business.", label: "Business records" },
  { value: "source.", label: "Sources" },
  { value: "research.", label: "Market research" },
  { value: "swot.", label: "SWOT analyses" },
  { value: "feasibility.", label: "Feasibility studies" },
  { value: "competitor.", label: "Competitor profiles" },
];

export function AuditPanel() {
  const [page, setPage] = React.useState(1);
  const [action, setAction] = React.useState("");
  const [open, setOpen] = React.useState<number | null>(null);

  const q = useQuery({
    queryKey: ["audit-logs", page, action],
    queryFn: () => api.get<Page<AuditEntry>>("/admin/audit-logs", { page, page_size: PAGE_SIZE, action }),
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / PAGE_SIZE)) : 1;

  return (
    <Card>
      <CardHeader title="Audit log" icon={<ScrollText />}
        description="Every sign-in, change, export and approval, newest first. Entries cannot be edited or deleted from the app."
        action={
          <NativeSelect aria-label="Filter by action" value={action} className="h-8 w-48 text-[13px]"
            onChange={(e) => { setAction(e.target.value); setPage(1); setOpen(null); }}>
            {ACTION_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </NativeSelect>
        } />

      {q.isError && <div className="px-5 pb-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>}
      {q.isLoading && <div className="space-y-2 px-5 pb-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>}
      {d && d.items.length === 0 && (
        <div className="px-5 pt-4 pb-10"><EmptyState title="No entries match this filter">Choose another action type, or All actions.</EmptyState></div>
      )}

      {d && d.items.length > 0 && (
        <div className={cn("relative overflow-x-auto border-t border-line", q.isPlaceholderData && "opacity-60")}>
          <table className="w-full text-left text-[13px]">
            <caption className="sr-only">Audit log</caption>
            <thead>
              <tr className="border-b border-line bg-surface-2 text-[12px] text-muted">
                <th scope="col" className="w-8 px-3 py-2"><span className="sr-only">Expand</span></th>
                <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">When</th>
                <th scope="col" className="px-3 py-2 font-medium">Who</th>
                <th scope="col" className="px-3 py-2 font-medium">Action</th>
                <th scope="col" className="px-3 py-2 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((e) => {
                const expanded = open === e.id;
                return (
                  <React.Fragment key={e.id}>
                    <tr className="cursor-pointer border-b border-line hover:bg-surface-2" onClick={() => setOpen(expanded ? null : e.id)}>
                      <td className="px-3 py-2">
                        <button type="button" aria-expanded={expanded} aria-controls={`audit-${e.id}`} aria-label={expanded ? "Hide details" : "Show details"}
                          onClick={(ev) => { ev.stopPropagation(); setOpen(expanded ? null : e.id); }}
                          className="grid size-6 cursor-pointer place-items-center rounded-[6px] text-muted hover:bg-sunken hover:text-ink">
                          <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} />
                        </button>
                      </td>
                      <td className="tabular px-3 py-2 whitespace-nowrap text-ink-2">{dateTime(e.created_at)}</td>
                      <td className="px-3 py-2 text-ink-2">{e.user_email ?? "System"}</td>
                      <td className="px-3 py-2"><code className="font-mono text-[12px] text-ink">{e.action}</code></td>
                      <td className="px-3 py-2 text-ink">{e.summary}</td>
                    </tr>
                    {expanded && (
                      <tr id={`audit-${e.id}`} className="border-b border-line bg-surface-2">
                        <td />
                        <td colSpan={4} className="px-3 pt-1 pb-3">
                          <dl className="grid gap-x-6 gap-y-1 text-[12.5px] sm:grid-cols-3">
                            <div><dt className="text-muted">Entity</dt><dd className="text-ink-2">{e.entity_type}{e.entity_id ? ` #${e.entity_id}` : ""}</dd></div>
                            <div><dt className="text-muted">IP address</dt><dd className="text-ink-2">{e.ip_address ?? "Not recorded"}</dd></div>
                            <div><dt className="text-muted">Entry</dt><dd className="tabular text-ink-2">#{e.id}</dd></div>
                          </dl>
                          {Object.keys(e.details ?? {}).length > 0 ? (
                            <pre className="mt-2 max-h-56 overflow-auto rounded-[8px] border border-line bg-sunken px-3 py-2 font-mono text-[12px] leading-5 text-ink-2">
                              {JSON.stringify(e.details, null, 2)}
                            </pre>
                          ) : <p className="mt-2 text-[12.5px] text-muted">No further details were recorded.</p>}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {d && d.total > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-[13px] text-muted">
          <span className="tabular">{num((page - 1) * PAGE_SIZE + 1)}–{num(Math.min(page * PAGE_SIZE, d.total))} of {num(d.total)}</span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => { setPage(page - 1); setOpen(null); }}><ChevronLeft /></Button>
            <span className="tabular px-1">Page {page} of {pages}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => { setPage(page + 1); setOpen(null); }}><ChevronRight /></Button>
          </div>
        </div>
      )}
    </Card>
  );
}
