"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, Bot, Building2, CheckCircle2, Clock3, FileText, Globe2, MapPinned, ShieldAlert, XCircle } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { ColumnChart, Donut, RankedBars, TrendChart } from "@/components/charts";
import { Kpi } from "@/components/kpi";
import { PageHeader } from "@/components/page-header";
import { DemoBadge, VerificationBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useRegion, useTaxonomy } from "@/hooks/use-region";
import { api } from "@/lib/api";
import { useScoutCommands } from "@/components/scout/bus";
import { date, duration, num, relative, titleCase } from "@/lib/format";
import type { Verification } from "@/lib/types";

interface Overview {
  kpis: {
    businesses: number; industries: number; reports: number; feasibility: number; research: number; swot: number;
    documents: number; agent_runs: number; agent_runs_7d: number; pending_approvals: number; demo_records: number;
    opportunity_areas: number; opportunity_category: string;
  };
  by_industry: { name: string; value: number }[];
  by_category: { name: string; value: number }[];
  by_verification: { name: string; value: number }[];
  by_town: { name: string; value: number }[];
  competitor_by_town: { name: string; value: number }[];
  recent_added: { id: number; name: string; category: string; locality: string | null; city: string | null; created_at: string; is_demo: boolean }[];
  recent_updated: { id: number; name: string; category: string; verification_status: Verification; updated_at: string }[];
  pipelines: { key: string; name: string; status: string | null; finished_at: string | null; records_processed: number | null; records_rejected: number | null; duration_ms: number | null }[];
  agent_activity: { day: string; runs: number; succeeded: number }[];
  activity_trend: { day: string; businesses_added: number; changes: number; reports: number }[];
  timeline: { id: number; action: string; summary: string; created_at: string; actor: string | null }[];
  provenance: string;
}

const STATUS_ICON: Record<string, React.ReactNode> = {
  succeeded: <CheckCircle2 className="size-4 text-success" />,
  partial: <ShieldAlert className="size-4 text-warning" />,
  failed: <XCircle className="size-4 text-danger" />,
  running: <Clock3 className="size-4 animate-pulse text-primary" />,
};

export default function OverviewPage() {
  const region = useRegion();
  const { data: tax } = useTaxonomy();
  const [industry, setIndustry] = React.useState("");
  const [verification, setVerification] = React.useState("");
  useScoutCommands("overview", (a) => {
    if (a.name !== "apply_filters") return;
    if (a.filters.industry !== undefined) setIndustry(a.filters.industry);
    if (a.filters.verification !== undefined) setVerification(a.filters.verification);
  });
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");

  const q = useQuery({
    queryKey: ["overview", region?.id, industry, verification, from, to],
    enabled: !!region,
    queryFn: () =>
      api.get<Overview>("/dashboard/overview", {
        region_id: region!.id, industry, verification, date_from: from, date_to: to,
      }),
  });
  const d = q.data;
  const filtered = !!(industry || verification || from || to);

  return (
    <>
      <PageHeader
        title="Overview"
        description={region ? `What the platform knows about ${region.name} today, and what changed recently.` : undefined}
        actions={
          <Button asChild variant="secondary">
            <Link href="/geo"><Globe2 />Open the map</Link>
          </Button>
        }
      />

      <div data-scout-panel="overview.filters" className="mb-6 flex flex-wrap items-end gap-2.5 rounded-[14px] border border-line bg-surface-2 p-3">
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          Industry
          <NativeSelect value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-48">
            <option value="">All industries</option>
            {tax?.industries.map((i) => <option key={i} value={i}>{i}</option>)}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          Verification
          <NativeSelect value={verification} onChange={(e) => setVerification(e.target.value)} className="w-40">
            <option value="">Any status</option>
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
            <option value="needs_review">Needs review</option>
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          Added from
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          Added to
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </label>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={() => { setIndustry(""); setVerification(""); setFrom(""); setTo(""); }}>
            Clear filters
          </Button>
        )}
      </div>

      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} className="mb-6" />}

      <div data-scout-panel="overview.kpis" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {d ? (
          <>
            <Kpi label="Businesses mapped" icon={Building2} value={num(d.kpis.businesses)}
              sub={`${d.kpis.industries} industries${d.kpis.demo_records ? `, ${num(d.kpis.demo_records)} demo records` : ""}`}
              info="Active business records in the directory for the current filters. Mostly from OpenStreetMap, so coverage is incomplete." accent />
            <Kpi label="Possible gaps" icon={MapPinned} value={num(d.kpis.opportunity_areas)}
              sub={`1 km cells with 5+ businesses but no ${d.kpis.opportunity_category.toLowerCase()}`}
              info="Grid cells with several businesses but no competitor of the chosen type nearby. A prompt to investigate, not a recommendation." />
            <Kpi label="Agent runs" icon={Bot} value={num(d.kpis.agent_runs)} sub={`${num(d.kpis.agent_runs_7d)} in the last 7 days`} />
            <Kpi label="Reports" icon={FileText} value={num(d.kpis.reports)}
              sub={`${num(d.kpis.feasibility)} feasibility studies, ${num(d.kpis.research)} research projects`} />
          </>
        ) : (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[106px] rounded-[14px]" />)
        )}
      </div>

      {d && d.kpis.pending_approvals > 0 && (
        <Link href="/pipelines?tab=approvals" className="mt-3 flex items-center gap-2 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13.5px] text-ink-2 hover:border-warning/60">
          <ShieldAlert className="size-4 text-warning" />
          {d.kpis.pending_approvals} database {d.kpis.pending_approvals === 1 ? "change is" : "changes are"} waiting for approval.
          <span className="ml-auto font-medium text-ink">Review</span>
        </Link>
      )}

      <div className="mt-6 grid gap-4 xl:grid-cols-[1.15fr_1fr]">
        <Card data-scout-panel="overview.business-mix">
          <CardHeader title="Business mix" description="Active records by industry" />
          <CardBody>
            {d ? (d.by_industry.length ? <Donut data={d.by_industry} /> : <EmptyState title="No businesses match these filters" />) : <Skeleton className="h-48" />}
          </CardBody>
        </Card>
        <Card data-scout-panel="overview.clusters">
          <CardHeader title="Where businesses cluster" description="Records within 2.5 km of each town centre" />
          <CardBody>
            {d ? <RankedBars data={d.by_town} label="Businesses" /> : <Skeleton className="h-56" />}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Activity, last 30 days" description="Records added, edits logged and reports generated" />
          <CardBody>
            {d ? (
              <TrendChart data={d.activity_trend.map((r) => ({ ...r, day: date(r.day).replace(/ \d{4}$/, "") }))} xKey="day" area
                series={[{ key: "changes", name: "Changes" }, { key: "businesses_added", name: "Businesses added" }, { key: "reports", name: "Reports" }]} />
            ) : <Skeleton className="h-56" />}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Top categories" />
          <CardBody>{d ? <RankedBars data={d.by_category.slice(0, 8)} label="Businesses" /> : <Skeleton className="h-56" />}</CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Data pipelines" description="Latest run of each pipeline"
            action={<Button asChild variant="ghost" size="sm"><Link href="/pipelines">View all</Link></Button>} />
          <CardBody className="space-y-2.5">
            {d?.pipelines.map((p) => (
              <div key={p.key} className="flex items-center gap-3 text-[13.5px]">
                {p.status ? STATUS_ICON[p.status] ?? <Activity className="size-4 text-muted" /> : <Clock3 className="size-4 text-muted" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ink">{p.name}</p>
                  <p className="text-[12px] text-muted">
                    {p.finished_at ? `${relative(p.finished_at)}, ${num(p.records_processed)} records, ${duration(p.duration_ms)}` : "Not run yet"}
                  </p>
                </div>
              </div>
            )) ?? <Skeleton className="h-32" />}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Agent activity" description="Runs per day, last 14 days" />
          <CardBody>
            {d ? (
              <ColumnChart data={d.agent_activity.map((r) => ({ ...r, day: date(r.day).slice(0, 6), failed: r.runs - r.succeeded }))} xKey="day" stacked integers height={200}
                series={[{ key: "succeeded", name: "Completed" }, { key: "failed", name: "Other" }]} />
            ) : <Skeleton className="h-48" />}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Recent changes" />
          <CardBody>
            <ol className="space-y-3">
              {d?.timeline.slice(0, 7).map((t) => (
                <li key={t.id} className="relative border-l border-line pl-3.5 text-[13px]">
                  <span className="absolute top-1.5 -left-[3.5px] size-1.5 rounded-full bg-primary" />
                  <p className="leading-5 text-ink">{t.summary}</p>
                  <p className="text-[12px] text-muted">{t.actor ?? "System"}, {relative(t.created_at)}</p>
                </li>
              )) ?? <Skeleton className="h-40" />}
              {d && d.timeline.length === 0 && <p className="text-[13px] text-muted">Nothing logged yet.</p>}
            </ol>
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card data-scout-panel="overview.recent">
          <CardHeader title="Recently added" action={<Button asChild variant="ghost" size="sm"><Link href="/directory?sort=-created_at">Directory</Link></Button>} />
          <ul className="divide-y divide-line border-t border-line">
            {d?.recent_added.map((b) => (
              <li key={b.id}>
                <Link href={`/directory/${b.id}`} className="flex items-center gap-3 px-5 py-2.5 text-[13.5px] hover:bg-surface-2">
                  <span className="min-w-0 flex-1 truncate text-ink">{b.name}</span>
                  {b.is_demo && <DemoBadge />}
                  <Badge>{titleCase(b.category)}</Badge>
                  <span className="w-24 text-right text-[12px] text-muted">{relative(b.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Recently updated" />
          <ul className="divide-y divide-line border-t border-line">
            {d?.recent_updated.map((b) => (
              <li key={b.id}>
                <Link href={`/directory/${b.id}`} className="flex items-center gap-3 px-5 py-2.5 text-[13.5px] hover:bg-surface-2">
                  <span className="min-w-0 flex-1 truncate text-ink">{b.name}</span>
                  <VerificationBadge status={b.verification_status} />
                  <span className="w-24 text-right text-[12px] text-muted">{relative(b.updated_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {d && <p className="mt-6 max-w-3xl text-[12.5px] leading-5 text-muted">{d.provenance}</p>}
    </>
  );
}
