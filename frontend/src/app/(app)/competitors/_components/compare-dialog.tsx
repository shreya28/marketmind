"use client";

import { useQuery } from "@tanstack/react-query";
import * as React from "react";

import { VerificationBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/misc";
import { ErrorState } from "@/components/ui/states";
import { api } from "@/lib/api";
import { metres } from "@/lib/format";
import type { CompetitorProfile } from "@/lib/types";

import { NotAvailable, PRESENCE_KEYS, PriceLevel } from "./shared";

function Items({ items }: { items: string[] }) {
  if (!items.length) return <NotAvailable />;
  return <ul className="list-disc space-y-0.5 pl-4">{items.map((s) => <li key={s}>{s}</li>)}</ul>;
}

const text = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? <NotAvailable /> : v);

const ROWS: { label: string; render: (c: CompetitorProfile) => React.ReactNode }[] = [
  { label: "Category", render: (c) => c.category_label },
  { label: "Locality", render: (c) => text(c.locality) },
  { label: "Record status", render: (c) => <VerificationBadge status={c.verification_status} /> },
  { label: "Price level", render: (c) => <PriceLevel level={c.price_level} verified={c.price_verified} /> },
  { label: "Value positioning (0–10)", render: (c) => <span className="tabular">{text(c.positioning_value)}</span> },
  { label: "Range positioning (0–10)", render: (c) => <span className="tabular">{text(c.positioning_range)}</span> },
  { label: "Strengths", render: (c) => <Items items={c.strengths} /> },
  { label: "Weaknesses", render: (c) => <Items items={c.weaknesses} /> },
  { label: "Products and services", render: (c) => <Items items={c.products_services} /> },
  { label: "Website", render: (c) => (c.website ? <span className="break-all">{c.website.replace(/^https?:\/\//, "")}</span> : <NotAvailable />) },
  { label: "Opening hours", render: (c) => text(c.opening_hours) },
  {
    label: "Online presence",
    render: (c) => {
      const known = PRESENCE_KEYS.filter((k) => typeof c.online_presence?.[k.key] === "boolean");
      if (!known.length) return <NotAvailable />;
      return (
        <div className="flex flex-wrap gap-1">
          {known.map((k) => <Badge key={k.key} tone={c.online_presence[k.key] ? "success" : "neutral"}>{k.label}: {c.online_presence[k.key] ? "Yes" : "No"}</Badge>)}
        </div>
      );
    },
  },
  { label: "Notes", render: (c) => (c.notes ? <span className="whitespace-pre-line">{c.notes}</span> : <NotAvailable />) },
];

/** Side-by-side comparison via GET /competitors/compare?ids=… */
export function CompareDialog({
  ids, distances, onClose,
}: { ids: number[]; distances: Map<number, number>; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["competitors-compare", ids],
    queryFn: () => api.get<{ items: CompetitorProfile[] }>("/competitors/compare", { ids }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" title="Compare competitors"
      description="Profile fields side by side. Not available means nobody has recorded it yet; nothing is inferred."
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
            <caption className="sr-only">Competitor comparison</caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="w-44 bg-surface-2 px-3 py-2.5 text-[14px] font-medium text-muted">Field</th>
                {q.data.items.map((c) => (
                  <th key={c.business_id} scope="col" className="bg-surface-2 px-3 py-2.5 align-bottom">
                    <span className="block text-[15.5px] font-semibold text-ink">{c.name}</span>
                    {distances.has(c.business_id) && (
                      <span className="tabular text-[14px] font-normal text-muted">{metres(distances.get(c.business_id))} away</span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.label} className="border-b border-line last:border-0">
                  <th scope="row" className="px-3 py-2.5 align-top text-[14.5px] font-medium text-ink-2">{r.label}</th>
                  {q.data.items.map((c) => <td key={c.business_id} className="px-3 py-2.5 align-top text-ink">{r.render(c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
