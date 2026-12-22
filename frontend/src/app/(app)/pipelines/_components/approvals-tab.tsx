"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ClipboardCheck, X } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { api, errorMessage } from "@/lib/api";
import { dateTime, num, relative, titleCase } from "@/lib/format";
import type { Approval } from "@/lib/types";

const STATUS_TONE: Record<Approval["status"], "warning" | "success" | "neutral" | "danger" | "primary"> = {
  pending: "warning", approved: "primary", executed: "success", rejected: "neutral", failed: "danger",
};
const RISK_TONE: Record<string, "danger" | "warning" | "neutral"> = { high: "danger", medium: "warning", low: "neutral" };

/** Exactly what approving a request will do. Mirrors dbhealth.decide() in the backend. */
function approveEffect(a: Approval): React.ReactNode {
  if (a.kind === "archive_duplicates") {
    const ids = Array.isArray(a.payload.business_ids) ? (a.payload.business_ids as number[]) : [];
    return (
      <>
        <p>
          Sets the status of {num(ids.length)} {ids.length === 1 ? "business" : "businesses"} to archived (the newer record of
          each likely duplicate pair). Archived records disappear from the directory, maps, counts and new reports.
        </p>
        <p>Nothing is deleted: an archived record can be restored by changing its status back to active.</p>
      </>
    );
  }
  if (a.kind === "vacuum_analyze") {
    return (
      <>
        <p>Runs VACUUM ANALYZE on the whole database straight away. It reclaims space from deleted rows and refreshes planner statistics.</p>
        <p>No data is changed. It briefly increases disk activity, so queries may be slower while it runs.</p>
      </>
    );
  }
  return <p>Executes the &quot;{a.title}&quot; request as described.</p>;
}

export function ApprovalsTab() {
  const can = useCan();
  const isAdmin = can("admin");
  const qc = useQueryClient();
  const [view, setView] = React.useState<"pending" | "decided">("pending");
  const [decision, setDecision] = React.useState<{ approval: Approval; approve: boolean } | null>(null);

  const q = useQuery({ queryKey: ["approvals"], queryFn: () => api.get<Approval[]>("/approvals") });

  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: number; approve: boolean }) => api.post<Approval>(`/approvals/${id}/decision`, { approve }),
    onSuccess: (a) => {
      setDecision(null);
      if (a.status === "executed") toast.success(a.outcome ?? "Approved and carried out");
      else if (a.status === "rejected") toast.success("Request rejected. Nothing changed.");
      else if (a.status === "failed") toast.error(`Approved, but it failed: ${a.outcome ?? "unknown error"}`);
      qc.invalidateQueries({ queryKey: ["approvals"] });
      qc.invalidateQueries({ queryKey: ["db-health"] });
      qc.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: (err) => toast.error(`Couldn't record the decision: ${errorMessage(err)}`),
  });

  const all = q.data ?? [];
  const pending = all.filter((a) => a.status === "pending");
  const decided = all.filter((a) => a.status !== "pending");
  const list = view === "pending" ? pending : decided;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={view} onValueChange={(v) => setView(v as "pending" | "decided")}>
          <TabsList aria-label="Approval status">
            <TabsTrigger value="pending">Pending{q.data ? ` (${pending.length})` : ""}</TabsTrigger>
            <TabsTrigger value="decided">Decided{q.data ? ` (${decided.length})` : ""}</TabsTrigger>
          </TabsList>
        </Tabs>
        {!isAdmin && <p className="text-[15px] text-muted">Only administrators can approve or reject requests.</p>}
      </div>

      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isLoading && <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-[14px]" />)}</div>}

      {q.data && list.length === 0 && (
        <Card className="py-12">
          <EmptyState icon={ClipboardCheck} title={view === "pending" ? "Nothing waiting for approval" : "No decisions yet"}>
            {view === "pending"
              ? "Database changes that need sign-off, such as archiving duplicates, appear here. Request one from the Health tab."
              : "Approved and rejected requests appear here with their outcome."}
          </EmptyState>
        </Card>
      )}

      {list.map((a) => (
        <Card key={a.id} className="px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-ink">{a.title}</h3>
              <p className="mt-0.5 text-[14.5px] text-muted">
                {titleCase(a.kind)}, requested by {a.requested_by} {relative(a.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={RISK_TONE[a.risk] ?? "neutral"}>{titleCase(a.risk)} risk</Badge>
              <Badge tone={STATUS_TONE[a.status] ?? "neutral"}>{titleCase(a.status)}</Badge>
            </div>
          </div>
          <p className="mt-2.5 text-[15.5px] leading-6 text-ink-2">{a.description}</p>

          {Object.keys(a.payload ?? {}).length > 0 && (
            <div className="mt-3">
              <p className="mb-1 text-[14px] font-medium text-muted">Payload</p>
              <pre className="max-h-56 overflow-auto rounded-[10px] border border-line bg-sunken px-3 py-2 font-mono text-[14px] leading-5 text-ink-2">
                {JSON.stringify(a.payload, null, 2)}
              </pre>
            </div>
          )}

          {a.status !== "pending" && (
            <Notice tone={a.status === "failed" ? "danger" : a.status === "executed" ? "success" : "info"} className="mt-3">
              {titleCase(a.status)} {a.decided_at ? dateTime(a.decided_at) : ""}.{a.outcome ? ` ${a.outcome}` : a.status === "rejected" ? " Nothing was changed." : ""}
            </Notice>
          )}

          {a.status === "pending" && isAdmin && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setDecision({ approval: a, approve: true })}><Check />Approve and run</Button>
              <Button size="sm" variant="secondary" onClick={() => setDecision({ approval: a, approve: false })}><X />Reject</Button>
            </div>
          )}
        </Card>
      ))}

      <ConfirmDialog
        open={!!decision}
        onOpenChange={(o) => !o && setDecision(null)}
        title={decision?.approve ? "Approve this change?" : "Reject this request?"}
        confirmLabel={decision?.approve ? "Approve and run" : "Reject request"}
        tone={decision?.approve ? "danger" : "primary"}
        loading={decide.isPending}
        onConfirm={() => decision && decide.mutate({ id: decision.approval.id, approve: decision.approve })}
        description={
          decision ? (
            <div className="space-y-2">
              <p className="font-medium text-ink">{decision.approval.title}</p>
              {decision.approve ? approveEffect(decision.approval) : <p>The request is marked as rejected. Nothing in the database changes, and the decision is recorded in the audit log.</p>}
            </div>
          ) : null
        }
      />
    </div>
  );
}
