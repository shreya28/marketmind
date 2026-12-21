"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ArrowLeft, CircleAlert, CircleCheck, CircleSlash, ExternalLink, Pencil, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

import { DemoBadge, EvidenceBadge, VerificationBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { ErrorState, Notice } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { api, errorMessage } from "@/lib/api";
import { date, metres, relative } from "@/lib/format";
import type { Business, NearbyBusiness, Verification } from "@/lib/types";

import { BusinessFormDialog } from "../_components/business-form";

const LocationPicker = dynamic(() => import("@/components/map/location-picker").then((m) => m.LocationPicker), {
  ssr: false,
  loading: () => <Skeleton className="h-64 rounded-[12px]" />,
});

function Row({ label, value, href }: { label: string; value: string | null | undefined; href?: string }) {
  return (
    <div className="grid grid-cols-[140px_1fr] gap-3 py-2.5 text-[13.5px]">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink">
        {value ? (href ? <a href={href} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">{value}</a> : value) : <span className="text-muted italic">Not recorded</span>}
      </dd>
    </div>
  );
}

const VERIFY_ACTIONS: { status: Verification; label: string; icon: typeof CircleCheck; hint: string }[] = [
  { status: "verified", label: "Mark verified", icon: CircleCheck, hint: "You have checked these details first-hand or against a reliable source." },
  { status: "needs_review", label: "Needs review", icon: CircleAlert, hint: "Something looks wrong or out of date." },
  { status: "rejected", label: "Reject", icon: CircleSlash, hint: "The business doesn’t exist or the record is unusable." },
];

export default function BusinessDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const can = useCan();
  const [edit, setEdit] = React.useState(false);
  const [verify, setVerify] = React.useState<Verification | null>(null);
  const [note, setNote] = React.useState("");
  const [confirm, setConfirm] = React.useState<"archive" | "delete" | null>(null);

  const q = useQuery({ queryKey: ["business", Number(id)], queryFn: () => api.get<Business>(`/businesses/${id}`) });
  const b = q.data;
  const nearby = useQuery({
    queryKey: ["nearby", b?.id],
    enabled: !!b,
    queryFn: () => api.get<{ results: NearbyBusiness[] }>("/geo/nearby", { lat: b!.latitude, lon: b!.longitude, radius_m: 750 }),
  });

  const refresh = (updated?: Business) => {
    if (updated) qc.setQueryData(["business", updated.id], updated);
    qc.invalidateQueries({ queryKey: ["businesses"] });
    qc.invalidateQueries({ queryKey: ["overview"] });
  };

  const verifyM = useMutation({
    mutationFn: () => api.post<Business>(`/businesses/${id}/verification`, { verification_status: verify, note: note || null }),
    onSuccess: (u) => { refresh(u); toast.success("Verification status updated"); setVerify(null); setNote(""); },
    onError: (e) => toast.error(`Couldn’t update: ${errorMessage(e)}`),
  });
  const statusM = useMutation({
    mutationFn: (action: "archive" | "restore") => api.post<Business>(`/businesses/${id}/${action}`),
    onSuccess: (u, action) => { refresh(u); toast.success(action === "archive" ? "Business archived" : "Business restored"); setConfirm(null); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const deleteM = useMutation({
    mutationFn: () => api.del(`/businesses/${id}`),
    onSuccess: () => { refresh(); toast.success("Business deleted permanently"); router.replace("/directory?status=archived"); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!b) return <div className="space-y-4"><Skeleton className="h-10 w-80" /><Skeleton className="h-80" /></div>;

  const osm = b.external_ref?.startsWith("osm:") ? `https://www.openstreetmap.org/${b.external_ref.slice(4)}` : null;
  const archived = b.status === "archived";

  return (
    <>
      <Link href="/directory" className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"><ArrowLeft className="size-4" />Business directory</Link>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className={`font-display text-[32px] leading-tight text-ink ${b.name.startsWith("Unnamed ") ? "italic text-ink-2" : ""}`}>{b.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="primary">{b.category_label}</Badge>
            <Badge>{b.industry}</Badge>
            <VerificationBadge status={b.verification_status} />
            {b.is_demo && <DemoBadge />}
            {archived && <Badge tone="warning">Archived</Badge>}
          </div>
        </div>
        {can("analyst") && (
          <div className="flex flex-wrap gap-2">
            {!archived && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil />Edit</Button>}
            {archived ? (
              <Button variant="secondary" loading={statusM.isPending} onClick={() => statusM.mutate("restore")}><ArchiveRestore />Restore</Button>
            ) : (
              <Button variant="secondary" onClick={() => setConfirm("archive")}><Archive />Archive</Button>
            )}
            {archived && can("admin") && <Button variant="danger" onClick={() => setConfirm("delete")}><Trash2 />Delete permanently</Button>}
          </div>
        )}
      </header>

      {b.name.startsWith("Unnamed ") && (
        <Notice tone="info" className="mb-4">OpenStreetMap has this place but no name for it. If you know the name, edit the record so it can be verified.</Notice>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Details" description={b.missing_fields.length ? `Not recorded: ${b.missing_fields.join(", ")}` : "All key fields are recorded."} />
            <CardBody>
              <dl className="divide-y divide-line">
                <Row label="Address" value={b.address} />
                <Row label="Locality" value={b.locality} />
                <Row label="Town or city" value={b.city} />
                <Row label="State" value={b.state} />
                <Row label="PIN code" value={b.postal_code} />
                <Row label="Phone" value={b.phone} href={b.phone ? `tel:${b.phone.replace(/\s/g, "")}` : undefined} />
                <Row label="Website" value={b.website} href={b.website ?? undefined} />
                <Row label="Opening hours" value={b.opening_hours} />
                <Row label="Description" value={b.description} />
                <Row label="Coordinates" value={`${b.latitude.toFixed(6)}, ${b.longitude.toFixed(6)}`} />
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Where this record came from" />
            <CardBody className="space-y-3 text-[13.5px]">
              <div className="flex flex-wrap items-center gap-2">
                <EvidenceBadge type={b.source?.source_type === "open_data" || osm ? "open_data" : b.source ? "secondary" : "unverified"} />
                <span className="text-ink">{b.source ? `${b.source.organisation}: ${b.source.title}` : "Analyst entry, no published source"}</span>
              </div>
              {b.source?.license && <p className="text-muted">Licence: {b.source.license}</p>}
              {osm && (
                <a href={osm} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-primary hover:underline">
                  View on OpenStreetMap<ExternalLink className="size-3.5" />
                </a>
              )}
              <p className="text-muted">
                Added {date(b.created_at)}, last changed {relative(b.updated_at)}
                {b.last_verified_at ? `, last verified ${date(b.last_verified_at)}` : ", never verified"}.
              </p>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Location" />
            <CardBody>
              <LocationPicker value={{ lat: b.latitude, lon: b.longitude }} center={[b.longitude, b.latitude]} onChange={() => {}} height={260} />
            </CardBody>
          </Card>
          {can("analyst") && !archived && (
            <Card>
              <CardHeader title="Verification" description="Record what you checked. Editing a verified record sends it back to review." />
              <CardBody className="flex flex-wrap gap-2">
                {VERIFY_ACTIONS.filter((a) => a.status !== b.verification_status).map((a) => (
                  <Button key={a.status} variant={a.status === "verified" ? "subtle" : "secondary"} size="sm" onClick={() => setVerify(a.status)}>
                    <a.icon />{a.label}
                  </Button>
                ))}
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Within 750 m" description="Other active businesses nearby" />
            <ul className="max-h-80 divide-y divide-line overflow-y-auto border-t border-line">
              {nearby.isLoading && <li className="p-4"><Skeleton className="h-24" /></li>}
              {nearby.data?.results.filter((n) => n.id !== b.id).slice(0, 25).map((n) => (
                <li key={n.id}>
                  <Link href={`/directory/${n.id}`} className="flex items-center gap-3 px-5 py-2 text-[13px] hover:bg-surface-2">
                    <span className="min-w-0 flex-1 truncate text-ink">{n.name}</span>
                    <span className="text-muted">{n.category_label ?? n.category}</span>
                    <span className="tabular w-14 text-right text-muted">{metres(n.distance_m)}</span>
                  </Link>
                </li>
              ))}
              {nearby.data && nearby.data.results.length <= 1 && <li className="px-5 py-4 text-[13px] text-muted">No other mapped businesses within 750 m.</li>}
            </ul>
          </Card>
        </div>
      </div>

      <BusinessFormDialog open={edit} onOpenChange={setEdit} business={b} onSaved={(u) => qc.setQueryData(["business", u.id], u)} />

      <Dialog
        open={!!verify}
        onOpenChange={(o) => !o && setVerify(null)}
        size="sm"
        title={VERIFY_ACTIONS.find((a) => a.status === verify)?.label ?? ""}
        description={VERIFY_ACTIONS.find((a) => a.status === verify)?.hint}
        footer={
          <>
            <Button variant="secondary" onClick={() => setVerify(null)}>Cancel</Button>
            <Button loading={verifyM.isPending} onClick={() => verifyM.mutate()}>Save status</Button>
          </>
        }
      >
        <Field label="Note for the audit log" htmlFor="v-note" hint="For example: called the shop on 12 Dec, address confirmed.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} />
        </Field>
      </Dialog>

      <ConfirmDialog
        open={confirm === "archive"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Archive this business?"
        description="It disappears from the directory, maps and analysis. You can restore it from the archived list at any time."
        confirmLabel="Archive business"
        loading={statusM.isPending}
        onConfirm={() => statusM.mutate("archive")}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        tone="danger"
        title="Delete permanently?"
        description={<>This removes <strong>{b.name}</strong> and can’t be undone. The deletion is recorded in the audit log.</>}
        confirmLabel="Delete permanently"
        loading={deleteM.isPending}
        onConfirm={() => deleteM.mutate()}
      />
    </>
  );
}
