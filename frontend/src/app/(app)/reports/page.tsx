"use client";

import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { ApiError, api } from "@/lib/api";
import type { Report } from "@/lib/types";

import { GeneratePanel } from "./_components/generate-panel";
import { ReportDocument } from "./_components/report-document";
import { ReportHistory } from "./_components/report-history";

function ReportsPageInner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const can = useCan();
  const raw = Number(params.get("id"));
  const id = Number.isInteger(raw) && raw > 0 ? raw : null;

  const open = (rid: number | null) => router.replace(rid ? `${pathname}?id=${rid}` : pathname, { scroll: false });

  const q = useQuery({
    queryKey: ["report", id],
    enabled: id !== null,
    queryFn: () => api.get<Report>(`/reports/${id}`),
    retry: (n, err) => !(err instanceof ApiError && err.status === 404) && n < 2,
  });

  return (
    <>
      <PageHeader
        title="Report studio"
        description="Generate reports from saved analyses and directory data, edit the narrative, and export to PDF, Excel or CSV. Each section shows where its evidence came from."
      />
      <div className="grid items-start gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-4">
          <div data-scout-panel="reports.generate">
          {can("analyst") ? <GeneratePanel onCreated={(r) => open(r.id)} /> : (
            <Notice>You can read and export reports. Generating and editing them needs the analyst role.</Notice>
          )}
          </div>
          <div data-scout-panel="reports.history"><ReportHistory selectedId={id} onSelect={(rid) => open(rid)} /></div>
        </div>

        <div className="min-w-0">
          {id === null && (
            <Card className="py-16">
              <EmptyState icon={FileText} title="No report open">
                Pick a report from the history, or choose a report type and generate a new one.
              </EmptyState>
            </Card>
          )}
          {id !== null && q.isLoading && <Skeleton className="h-[640px] rounded-[14px]" />}
          {id !== null && q.isError && (
            q.error instanceof ApiError && q.error.status === 404 ? (
              <Card className="py-16">
                <EmptyState icon={FileText} title="This report no longer exists">
                  It may have been deleted. Choose another report from the history.
                </EmptyState>
              </Card>
            ) : <ErrorState error={q.error} onRetry={() => q.refetch()} />
          )}
          {q.data && id !== null && <ReportDocument key={q.data.id} report={q.data} onDeleted={() => open(null)} />}
        </div>
      </div>
    </>
  );
}

export default function ReportsPage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-96" />}>
      <ReportsPageInner />
    </React.Suspense>
  );
}
