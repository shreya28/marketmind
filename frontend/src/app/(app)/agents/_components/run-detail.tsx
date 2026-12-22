"use client";

import { useQuery } from "@tanstack/react-query";
import { BookOpen, CircleCheck, CircleDashed, CircleX, ExternalLink, FileText, Lightbulb, ListChecks, ShieldAlert, Wrench } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { EvidenceBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Details, Skeleton, Spinner } from "@/components/ui/misc";
import { ErrorState, Notice } from "@/components/ui/states";
import { api } from "@/lib/api";
import { dateTime, duration } from "@/lib/format";
import type { AgentResult, AgentRun, AgentStep } from "@/lib/types";
import { cn } from "@/lib/utils";

import { chatLabel } from "./labels";
import { hasResult, intentLabel, isActive, RunStatusBadge, runDuration } from "./shared";

function Json({ label, value }: { label: string; value: unknown }) {
  const empty = !value || (typeof value === "object" && Object.keys(value as object).length === 0);
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[14px] font-medium text-muted">{label}</p>
      {empty ? (
        <p className="text-[14px] text-muted">None</p>
      ) : (
        <pre className="max-h-72 overflow-auto rounded-[8px] border border-line bg-sunken px-3 py-2 font-mono text-[13.5px] leading-5 text-ink-2">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}

function StepIcon({ status }: { status: string }) {
  const base = "relative z-10 grid size-6 place-items-center rounded-full border bg-surface";
  if (status === "succeeded") return <span className={cn(base, "border-success/40 text-success")}><CircleCheck className="size-3.5" /></span>;
  if (status === "failed") return <span className={cn(base, "border-danger/40 text-danger")}><CircleX className="size-3.5" /></span>;
  if (status === "needs_approval") return <span className={cn(base, "border-warning/40 text-warning")}><ShieldAlert className="size-3.5" /></span>;
  return <span className={cn(base, "border-line-strong text-muted")}><CircleDashed className="size-3.5" /></span>;
}

function Timeline({ steps, running }: { steps: AgentStep[]; running: boolean }) {
  return (
    <ol className="relative">
      {steps.map((s, i) => (
        <li key={s.seq} className="relative flex gap-3 pb-4">
          {(i < steps.length - 1 || running) && <span className="absolute top-6 bottom-0 left-3 w-px bg-line" aria-hidden />}
          <StepIcon status={s.status} />
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-[15.5px] font-medium text-ink">{s.agent_label}</span>
              {s.tool && <Badge tone="outline"><Wrench />{s.tool}</Badge>}
              <span className="tabular ml-auto text-[14px] text-muted">{duration(s.duration_ms)}</span>
            </div>
            <p className="mt-0.5 text-[15px] leading-5 text-ink-2">{s.action}</p>
            {s.error && <p className="mt-1 text-[14.5px] leading-5 text-danger">{s.error}</p>}
            <div className="mt-2">
              <Details summary={<span>Input and output <span className="font-normal text-muted">(step {s.seq})</span></span>}>
                <div className="grid gap-3 lg:grid-cols-2">
                  <Json label="Input" value={s.input} />
                  <Json label="Output" value={s.output} />
                </div>
              </Details>
            </div>
          </div>
        </li>
      ))}
      {running && (
        <li className="flex items-center gap-3 text-[15px] text-muted" aria-live="polite">
          <span className="grid size-6 place-items-center"><Spinner /></span>
          Working on the next step…
        </li>
      )}
    </ol>
  );
}

function Plan({ plan, steps, active }: { plan: string[]; steps: AgentStep[]; active: boolean }) {
  const doneLabels = new Set(steps.map((s) => s.agent_label));
  const failed = new Set(steps.filter((s) => s.status === "failed").map((s) => s.agent_label));
  const current = active ? plan.find((p) => !doneLabels.has(p)) : undefined;
  return (
    <ol className="flex flex-wrap items-center gap-1.5">
      {plan.map((p, i) => {
        const state = failed.has(p) ? "failed" : doneLabels.has(p) ? "done" : p === current ? "current" : "pending";
        return (
          <li key={`${p}-${i}`} className="flex items-center gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[14px] leading-5",
                state === "done" && "border-success/30 bg-success-soft text-ink-2",
                state === "failed" && "border-danger/30 bg-danger-soft text-ink-2",
                state === "current" && "border-primary/40 bg-primary-soft text-ink",
                state === "pending" && "border-line bg-surface-2 text-muted",
              )}
            >
              <span className="tabular text-[13px] text-muted">{i + 1}</span>
              {p}
              {state === "current" && <Spinner className="size-3 border-[1.5px]" />}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function List({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("list-disc space-y-1.5 pl-5 text-[15.5px] leading-6 text-ink-2", className)}>
      {items.map((t, i) => <li key={i}>{t}</li>)}
    </ul>
  );
}

function Section({ title, badge, caption, children }: { title: string; badge?: React.ReactNode; caption?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
        {badge}
      </div>
      {caption && <p className="mb-2 text-[14.5px] leading-5 text-muted">{caption}</p>}
      {children}
    </section>
  );
}

function Artifacts({ a }: { a: AgentResult["artifacts"] }) {
  const links: { href: string; label: string; note: string }[] = [];
  if (a.feasibility_id) links.push({ href: `/feasibility?id=${a.feasibility_id}`, label: "Feasibility study", note: "Edit the assumptions and rerun the scenarios" });
  if (a.swot_id) links.push({ href: "/research", label: "SWOT analysis", note: "Review it with the other research" });
  if (a.report_id) links.push({ href: `/reports?id=${a.report_id}`, label: "Report", note: "Review and export as PDF or Excel" });
  if (a.approval_id) links.push({ href: "/pipelines?tab=approvals", label: "Approval request", note: "Approve or reject the proposed change" });
  if (!links.length) return null;
  return (
    <Section title="What this run created">
      <div className="grid gap-2 sm:grid-cols-2">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="group flex items-start gap-3 rounded-[10px] border border-line bg-surface px-3.5 py-2.5 hover:border-primary/40 hover:bg-primary-soft/40">
            <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15.5px] font-medium text-ink">{l.label}</span>
              <span className="block text-[14px] text-muted">{l.note}</span>
            </span>
            <ExternalLink className="mt-0.5 size-3.5 text-muted group-hover:text-primary" />
          </Link>
        ))}
      </div>
    </Section>
  );
}

function Result({ r }: { r: AgentResult }) {
  return (
    <Card>
      <CardHeader title="Findings" description="Facts, estimates and assumptions are kept apart. Read the labels before relying on a figure." />
      <CardBody className="space-y-5">
        <p className="text-[17px] leading-7 font-medium text-ink">{r.headline}</p>

        {r.warnings.length > 0 && (
          <Notice tone="warning" title="Before you rely on this">
            <List items={r.warnings} className="mt-1" />
          </Notice>
        )}

        {r.ai_summary && (
          <Section title="Summary" badge={<EvidenceBadge type="ai_generated" />} caption={`Written by ${chatLabel(r.llm_backend)} from the points below only. Check it against them.`}>
            <p className="rounded-[10px] border border-ochre/25 bg-ochre-soft/50 px-3.5 py-2.5 text-[15.5px] leading-6 whitespace-pre-wrap text-ink-2">{r.ai_summary}</p>
          </Section>
        )}

        {r.verified_facts.length > 0 && (
          <Section title="From the platform's records" caption="Counts and lookups from the directory and documents. Coverage of mapped data is incomplete.">
            <List items={r.verified_facts} />
          </Section>
        )}

        {r.estimates.length > 0 && (
          <Section title="Estimates" badge={<EvidenceBadge type="calculated" />} caption="Model and formula outputs. They depend on the assumptions below and are not observations.">
            <List items={r.estimates} />
          </Section>
        )}

        {r.assumptions.length > 0 && (
          <Section title="Assumptions" badge={<EvidenceBadge type="assumption" />} caption="Replace these with sourced figures where you can.">
            <List items={r.assumptions} />
          </Section>
        )}

        {r.recommendations.length > 0 && (
          <Section title="Recommended next steps">
            <ul className="space-y-1.5 text-[15.5px] leading-6 text-ink-2">
              {r.recommendations.map((t, i) => (
                <li key={i} className="flex gap-2"><Lightbulb className="mt-1 size-4 shrink-0 text-primary" />{t}</li>
              ))}
            </ul>
          </Section>
        )}

        <Artifacts a={r.artifacts ?? {}} />

        {r.citations?.length > 0 && (
          <Section title="Sources cited">
            <ol className="space-y-2">
              {r.citations.map((c) => (
                <li key={`${c.n}-${c.chunk_id}`} className="flex gap-2.5 rounded-[10px] border border-line bg-surface-2 px-3.5 py-2.5">
                  <span className="tabular mt-0.5 grid size-5 shrink-0 place-items-center rounded-[5px] bg-primary-soft text-[13px] font-semibold text-primary">{c.n}</span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink"><BookOpen className="mr-1 inline size-3.5 text-muted" />{c.document_title ?? "Untitled document"}<span className="font-normal text-muted">, {c.locator}</span></p>
                    <p className="mt-0.5 line-clamp-3 text-[14.5px] leading-5 text-ink-2">{c.excerpt}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Section>
        )}
      </CardBody>
    </Card>
  );
}

export function RunDetail({ runId }: { runId: number }) {
  const q = useQuery({
    queryKey: ["agent-run", runId],
    queryFn: () => api.get<AgentRun>(`/agents/runs/${runId}`),
    refetchInterval: (query) => (query.state.data && isActive(query.state.data.status) ? 1500 : false),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-36 rounded-[14px]" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    );
  }

  const run = q.data;
  const steps = run.steps ?? [];
  const active = isActive(run.status);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title={`Run ${run.id}`}
          description={`${intentLabel(run.intent)}, started ${dateTime(run.started_at)}, ${runDuration(run)}`}
          action={<RunStatusBadge status={run.status} />}
        />
        <CardBody className="space-y-4">
          <blockquote className="rounded-[10px] border-l-2 border-primary bg-surface-2 px-3.5 py-2.5 text-[16px] leading-6 text-ink">
            {run.request}
          </blockquote>
          {run.plan.length > 0 ? (
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[14.5px] text-muted"><ListChecks className="size-3.5" />Plan chosen by the supervisor</p>
              <Plan plan={run.plan} steps={steps} active={active} />
            </div>
          ) : active ? (
            <p className="flex items-center gap-2 text-[15px] text-muted"><Spinner />The supervisor is reading the request and choosing a plan…</p>
          ) : null}
          {run.llm_backend && (
            <p className="text-[14px] text-muted">Language model for this run: {chatLabel(run.llm_backend)}. It writes only the summary; the other sections are assembled from tool outputs.</p>
          )}
        </CardBody>
      </Card>

      {run.status === "failed" && (
        <Notice tone="danger" title="This run stopped with an error">
          {run.error ?? "No error message was recorded."} Steps completed before the failure are shown below.
        </Notice>
      )}
      {run.status === "needs_approval" && (
        <Notice tone="warning" title="Waiting for a human decision">
          An agent proposed a change to the database. Nothing has been changed yet.{" "}
          <Button asChild variant="link" size="sm"><Link href="/pipelines?tab=approvals">Review the approval request</Link></Button>
        </Notice>
      )}

      {hasResult(run.result) && <Result r={run.result} />}

      <Card>
        <CardHeader title="Steps" description="Every tool call is validated and logged, including the ones that failed." />
        <CardBody>
          {steps.length ? (
            <Timeline steps={steps} running={active} />
          ) : active ? (
            <p className="flex items-center gap-2 text-[15px] text-muted"><Spinner />Waiting for the first step…</p>
          ) : (
            <p className="text-[15px] text-muted">No steps were recorded for this run.</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
