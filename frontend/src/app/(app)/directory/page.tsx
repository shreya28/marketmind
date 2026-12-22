"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Building2, Download, Plus, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { DemoBadge, VerificationBadge } from "@/components/evidence";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { type Column, DataTable } from "@/components/ui/data-table";
import { Input, NativeSelect } from "@/components/ui/form";
import { Switch } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { useRegion, useTaxonomy } from "@/hooks/use-region";
import { api } from "@/lib/api";
import { num, relative } from "@/lib/format";
import type { Business, Page } from "@/lib/types";

import { BusinessFormDialog } from "./_components/business-form";

const PAGE_SIZE = 25;

function useParamState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const get = (k: string, d = "") => params.get(k) ?? d;
  const set = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      if (!("page" in patch)) next.delete("page");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, router, pathname],
  );
  return { get, set };
}

function DirectoryInner() {
  const { get, set } = useParamState();
  const router = useRouter();
  const region = useRegion();
  const can = useCan();
  const { data: tax } = useTaxonomy();
  const [addOpen, setAddOpen] = React.useState(false);
  const [q, setQ] = React.useState(get("q"));

  React.useEffect(() => {
    const t = setTimeout(() => { if (q !== get("q")) set({ q }); }, 300);
    return () => clearTimeout(t);
  }, [q, get, set]);

  const sort = get("sort", "name");
  const page = Number(get("page", "1"));
  const status = get("status", "active");
  const includeDemo = get("demo", "1") === "1";
  const filters = {
    q: get("q"), industry: get("industry"), category: get("category"), verification: get("verification"), status,
    include_demo: includeDemo, sort: sort.replace(/^-/, ""), order: sort.startsWith("-") ? "desc" : "asc", page, page_size: PAGE_SIZE,
    region_id: region?.id,
  };
  const list = useQuery({
    queryKey: ["businesses", filters],
    queryFn: () => api.get<Page<Business>>("/businesses", filters),
    placeholderData: keepPreviousData,
    enabled: !!region,
  });

  const cats = tax?.categories.filter((c) => !filters.industry || c.industry === filters.industry) ?? [];

  const columns: Column<Business>[] = React.useMemo(() => [
    {
      id: "name", header: "Name", sortKey: "name",
      cell: (b) => (
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium text-ink">
            <span className={b.name.startsWith("Unnamed ") ? "text-muted italic" : undefined}>{b.name}</span>
            {b.is_demo && <DemoBadge />}
          </p>
          <p className="truncate text-[12px] text-muted">{[b.address, b.locality].filter(Boolean).join(", ") || "Address not recorded"}</p>
        </div>
      ),
    },
    { id: "category", header: "Category", sortKey: "category", cell: (b) => <span className="text-ink-2">{b.category_label}</span> },
    { id: "industry", header: "Industry", sortKey: "industry", cell: (b) => <span className="text-ink-2">{b.industry}</span> },
    { id: "town", header: "Town", cell: (b) => <span className="text-ink-2">{b.city ?? "—"}</span> },
    { id: "verification", header: "Status", cell: (b) => <VerificationBadge status={b.verification_status} /> },
    {
      id: "complete", header: "Completeness", align: "right",
      cell: (b) => {
        const total = 6;
        const have = total - Math.min(total, b.missing_fields.length);
        return (
          <span className="inline-flex items-center gap-2" title={b.missing_fields.length ? `Missing: ${b.missing_fields.join(", ")}` : "All key fields present"}>
            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-sunken">
              <span className="block h-full rounded-full bg-sage" style={{ width: `${(have / total) * 100}%` }} />
            </span>
            <span className="tabular w-8 text-[12px] text-muted">{have}/{total}</span>
          </span>
        );
      },
    },
    { id: "updated", header: "Updated", sortKey: "updated_at", align: "right", cell: (b) => <span className="text-[12.5px] text-muted">{relative(b.updated_at)}</span> },
  ], []);

  function exportCsv() {
    const rows = list.data?.items ?? [];
    const head = ["id", "name", "category", "industry", "address", "locality", "city", "phone", "website", "latitude", "longitude", "verification_status", "source", "is_demo"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [head.join(","), ...rows.map((b) => [b.id, b.name, b.category_label, b.industry, b.address, b.locality, b.city, b.phone, b.website, b.latitude, b.longitude, b.verification_status, b.source?.organisation ?? "Analyst entry", b.is_demo].map(esc).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `businesses-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader
        title="Business directory"
        description="Every business record in the study area, with its source and verification status. Most records come from OpenStreetMap and are unverified until someone checks them."
        actions={
          <>
            <Button variant="secondary" onClick={exportCsv} disabled={!list.data?.items.length}><Download />Export this page</Button>
            {can("analyst") && <Button onClick={() => setAddOpen(true)}><Plus />Add business</Button>}
          </>
        }
      />

      <Card data-scout-panel="directory.table">
        <div data-scout-panel="directory.filters" className="flex flex-wrap items-center gap-2.5 border-b border-line p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input aria-label="Search businesses" placeholder="Search by name, address or locality" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <NativeSelect aria-label="Industry" value={filters.industry} onChange={(e) => set({ industry: e.target.value, category: null })} className="w-44">
            <option value="">All industries</option>
            {tax?.industries.map((i) => <option key={i} value={i}>{i}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Category" value={filters.category} onChange={(e) => set({ category: e.target.value })} className="w-44">
            <option value="">All categories</option>
            {cats.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Verification" value={filters.verification} onChange={(e) => set({ verification: e.target.value })} className="w-36">
            <option value="">Any status</option>
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
            <option value="needs_review">Needs review</option>
            <option value="rejected">Rejected</option>
          </NativeSelect>
          <NativeSelect aria-label="Record state" value={status} onChange={(e) => set({ status: e.target.value })} className="w-32">
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </NativeSelect>
          <label className="flex items-center gap-2 px-1 text-[13px] text-ink-2">
            <Switch checked={includeDemo} onCheckedChange={(v) => set({ demo: v ? null : "0" })} aria-label="Include demo records" />
            Demo records
          </label>
        </div>
        {list.isError ? (
          <div className="p-4"><ErrorState error={list.error} onRetry={() => list.refetch()} /></div>
        ) : (
          <DataTable
            rows={list.data?.items ?? []}
            columns={columns}
            getRowId={(b) => b.id}
            loading={list.isLoading}
            sort={sort}
            onSort={(s) => set({ sort: s })}
            onRowClick={(b) => router.push(`/directory/${b.id}`)}
            caption="Businesses"
            page={page}
            pageSize={PAGE_SIZE}
            total={list.data?.total}
            onPage={(p) => set({ page: String(p) })}
            empty={
              <EmptyState icon={Building2} title="No businesses match" action={<Button variant="secondary" onClick={() => { setQ(""); router.replace("/directory"); }}>Clear filters</Button>}>
                Try a broader search or remove a filter.
              </EmptyState>
            }
          />
        )}
      </Card>
      {list.data && <p className="mt-3 text-[12.5px] text-muted">{num(list.data.total)} records. Business data © OpenStreetMap contributors (ODbL) and analyst entries.</p>}

      <BusinessFormDialog open={addOpen} onOpenChange={setAddOpen} onSaved={(b) => router.push(`/directory/${b.id}`)} />
    </>
  );
}

export default function DirectoryPage() {
  return (
    <React.Suspense>
      <DirectoryInner />
    </React.Suspense>
  );
}
