"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Gauge, RefreshCw, ShieldAlert, ShieldCheck, Timer, Wrench, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

import { Kpi } from "@/components/kpi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { type Column, DataTable } from "@/components/ui/data-table";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Details, Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { api, errorMessage } from "@/lib/api";
import { dateTime, num, pct } from "@/lib/format";

import { APPROVAL_ACTIONS, type CheckStatus, type DbHealth, type Recommendation, SAFE_ACTIONS, type SlowQuery } from "./types";

/** Plain-language explanation of what each check looks at. */
const CHECK_HELP: Record<string, string> = {
  connections: "Open database connections against the server limit. Many connections idle in a transaction can block maintenance.",
  migrations: "Whether the schema is at a recorded Alembic revision. Without one, the tables may not match the application.",
  dead_rows: "Rows left behind by updates and deletes. Over 20% of live rows in a table slows scans until VACUUM reclaims them.",
  indexes: "Large tables (over 1,000 rows) read mostly by sequential scans may be missing an index.",
  duplicates: "Pairs of active businesses with the same category, similar names and less than 60 m apart.",
  consistency: "Active businesses whose coordinates fall outside their region's bounding box.",
};

const STATUS: Record<CheckStatus, { label: string; tone: "success" | "warning" | "danger"; icon: typeof CheckCircle2 }> = {
  ok: { label: "Healthy", tone: "success", icon: CheckCircle2 },
  warning: { label: "Needs attention", tone: "warning", icon: ShieldAlert },
  error: { label: "Problem", tone: "danger", icon: XCircle },
};

/** What approving each request will do, used in the request confirmation. */
const REQUEST_EFFECT: Record<string, string> = {
  archive_duplicates:
    "This creates an approval request listing the newer record of each likely duplicate pair. Nothing is archived until an administrator approves it on the Approvals tab.",
  vacuum_analyze:
    "This creates an approval request to run VACUUM ANALYZE on the whole database. Nothing runs until an administrator approves it on the Approvals tab.",
};

export function HealthTab() {
  const can = useCan();
  const isAdmin = can("admin");
  const qc = useQueryClient();
  const router = useRouter();
  const [pending, setPending] = React.useState<Recommendation | null>(null);

  const q = useQuery({ queryKey: ["db-health"], queryFn: () => api.get<DbHealth>("/database/health") });

  const act = useMutation({
    mutationFn: (action: string) => api.post<{ status: string; approval_id?: number }>("/database/actions", { action }),
    onSuccess: (res, action) => {
      setPending(null);
      if (res.status === "approval_requested") {
        toast.success("Approval requested. Nothing has changed yet.", {
          action: { label: "Review", onClick: () => router.replace("/pipelines?tab=approvals") },
        });
        qc.invalidateQueries({ queryKey: ["approvals"] });
        qc.invalidateQueries({ queryKey: ["overview"] });
      } else {
        toast.success(action === "analyze" ? "Planner statistics refreshed" : "Done");
        qc.invalidateQueries({ queryKey: ["db-health"] });
      }
    },
    onError: (err) => toast.error(`Couldn't run this action: ${errorMessage(err)}`),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;

  const safe = d?.recommendations.filter((r) => !r.requires_approval) ?? [];
  const gated = d?.recommendations.filter((r) => r.requires_approval) ?? [];

  const slowCols: Column<SlowQuery>[] = [
    { id: "query", header: "Query (first 160 characters)", cell: (s) => <code className="block max-w-xl truncate font-mono text-[14px] text-ink-2" title={s.query}>{s.query}</code> },
    { id: "calls", header: "Calls", align: "right", cell: (s) => num(s.calls) },
    { id: "mean", header: "Mean time", align: "right", cell: (s) => `${num(s.mean_ms, 2)} ms` },
    { id: "total", header: "Total time", align: "right", cell: (s) => `${num(s.total_ms, 1)} ms` },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[15px] text-muted">{d ? `Checked ${dateTime(d.checked_at)}. Figures are read live from PostgreSQL statistics.` : "Checking the database"}</p>
        <Button variant="secondary" size="sm" onClick={() => q.refetch()} loading={q.isFetching}><RefreshCw />Check again</Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {d ? (
          <>
            <Kpi label="Database size" icon={Gauge} value={d.database_size} sub={`Schema revision ${d.migration_revision ?? "not recorded"}`} />
            <Kpi label="Connections" icon={Timer} value={`${num(d.connections.total)} / ${num(d.connections.max)}`}
              sub={`${num(d.connections.active)} active, ${num(d.connections.idle_in_tx)} idle in transaction`} />
            <Kpi label="Active businesses" icon={ShieldCheck} value={num(d.quality.total_active)}
              sub={`${num(d.quality.possible_duplicates.length)} likely duplicate pairs`} />
            <Kpi label="Field completeness" icon={CheckCircle2} value={pct(d.quality.completeness_pct)}
              info="Share of phone, website, address, PIN code and opening hours that are filled in across active businesses. Calculated from the directory." />
          </>
        ) : Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[106px] rounded-[14px]" />)}
      </div>

      <Card>
        <CardHeader title="Health checks" description="Each check explains what it looks at. Warnings are prompts to investigate, not failures." />
        {d ? (
          <ul className="divide-y divide-line border-t border-line">
            {d.checks.map((c) => {
              const s = STATUS[c.status] ?? STATUS.warning;
              const Icon = s.icon;
              return (
                <li key={c.key} className="grid gap-2 px-5 py-3.5 md:grid-cols-[200px_150px_1fr] md:items-start">
                  <p className="font-medium text-ink">{c.label}</p>
                  <div><Badge tone={s.tone}><Icon />{s.label}</Badge></div>
                  <div className="text-[15px]">
                    <p className="text-ink-2">{c.detail}</p>
                    {CHECK_HELP[c.key] && <p className="mt-0.5 text-[14.5px] leading-5 text-muted">{CHECK_HELP[c.key]}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <CardBody><Skeleton className="h-56" /></CardBody>}
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Safe maintenance" icon={<Wrench />}
            description="Runs immediately. These do not change or remove any data." />
          <CardBody className="space-y-3">
            {d ? safe.map((r) => (
              <ActionRow key={r.action} rec={r}
                button={isAdmin && SAFE_ACTIONS.has(r.action) ? (
                  <Button variant="secondary" size="sm" onClick={() => setPending(r)}>Run</Button>
                ) : null} />
            )) : <Skeleton className="h-16" />}
            {!isAdmin && <p className="text-[14.5px] text-muted">Only administrators can run maintenance.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Changes that need approval" icon={<ShieldAlert />}
            description="Requesting one creates an approval record. Nothing changes until an administrator approves it." />
          <CardBody className="space-y-3">
            {d ? (gated.length ? gated.map((r) => (
              <ActionRow key={`${r.action}-${r.title}`} rec={r}
                button={!APPROVAL_ACTIONS.has(r.action) ? (
                  <span className="text-[14px] text-muted">Needs a developer</span>
                ) : isAdmin ? (
                  <Button variant="secondary" size="sm" onClick={() => setPending(r)}>Request approval</Button>
                ) : null} />
            )) : <p className="text-[15px] text-muted">Nothing needs approval right now.</p>) : <Skeleton className="h-16" />}
            {d && gated.length > 0 && (
              <Link href="/pipelines?tab=approvals" className="inline-block text-[15px] text-primary hover:underline">See approval requests</Link>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Slowest queries" description="Ten statements with the highest mean execution time, from pg_stat_statements." />
        {d && !d.slow_query_tracking ? (
          <CardBody>
            <Notice>
              Slow-query tracking is off because the pg_stat_statements extension is not installed. An administrator can enable
              it in PostgreSQL (shared_preload_libraries, then CREATE EXTENSION pg_stat_statements).
            </Notice>
          </CardBody>
        ) : (
          <DataTable rows={d?.slow_queries ?? []} columns={slowCols} getRowId={(s) => s.query} loading={!d} dense caption="Slowest queries"
            empty={<EmptyState title="No query statistics yet">Statistics build up as the application is used.</EmptyState>} />
        )}
      </Card>

      {d && (d.unused_indexes.length > 0 || d.tables.length > 0) && (
        <Details summary="Table and index statistics">
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-[14.5px]">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th scope="col" className="py-1.5 pr-3 font-medium">Table</th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">Live rows</th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">Dead rows</th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">Sequential scans</th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">Index scans</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Size</th>
                </tr>
              </thead>
              <tbody>
                {d.tables.map((t) => (
                  <tr key={t.table} className="border-b border-line last:border-0">
                    <td className="py-1.5 pr-3 font-mono text-ink">{t.table}</td>
                    <td className="tabular py-1.5 pr-3 text-right">{num(t.rows)}</td>
                    <td className="tabular py-1.5 pr-3 text-right">{num(t.dead_rows)}</td>
                    <td className="tabular py-1.5 pr-3 text-right">{num(t.seq_scan)}</td>
                    <td className="tabular py-1.5 pr-3 text-right">{num(t.idx_scan)}</td>
                    <td className="tabular py-1.5 text-right">{t.size}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.unused_indexes.length > 0 && (
            <p className="mt-3 text-muted">
              Indexes never used since statistics were reset: {d.unused_indexes.map((u) => `${u.index} on ${u.table} (${u.size})`).join("; ")}.
              Review before dropping; statistics reset on restart.
            </p>
          )}
        </Details>
      )}

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.requires_approval ? "Request approval?" : "Run ANALYZE now?"}
        confirmLabel={pending?.requires_approval ? "Request approval" : "Run ANALYZE"}
        loading={act.isPending}
        onConfirm={() => pending && act.mutate(pending.action)}
        description={
          pending?.requires_approval ? (
            <div className="space-y-2">
              <p className="font-medium text-ink">{pending.title}</p>
              <p>{REQUEST_EFFECT[pending.action] ?? pending.why}</p>
            </div>
          ) : (
            <p>
              Refreshes the query planner&apos;s statistics for every table. It reads data but does not change it, and
              usually finishes in seconds. The run is recorded in the audit log.
            </p>
          )
        }
      />
    </div>
  );
}

function ActionRow({ rec, button }: { rec: Recommendation; button: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-[10px] border border-line bg-surface-2 px-3.5 py-3">
      <div className="min-w-0 text-[15px]">
        <p className="font-medium text-ink">{rec.title}</p>
        <p className="mt-0.5 leading-5 text-muted">{rec.why}</p>
      </div>
      {button && <div className="shrink-0">{button}</div>}
    </div>
  );
}
