"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import dynamic from "next/dynamic";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/states";
import { useRegion, useTaxonomy } from "@/hooks/use-region";
import { api, ApiError, errorMessage, fieldErrors } from "@/lib/api";
import { metres } from "@/lib/format";
import type { Business, DuplicateCandidate, Source } from "@/lib/types";

const LocationPicker = dynamic(() => import("@/components/map/location-picker").then((m) => m.LocationPicker), {
  ssr: false,
  loading: () => <Skeleton className="h-60 rounded-[12px]" />,
});

type FormState = {
  name: string; category: string; description: string; address: string; locality: string; city: string; state: string;
  postal_code: string; phone: string; website: string; opening_hours: string; latitude: string; longitude: string; source_id: string;
};

const empty: FormState = {
  name: "", category: "", description: "", address: "", locality: "", city: "", state: "Tamil Nadu", postal_code: "",
  phone: "", website: "", opening_hours: "", latitude: "", longitude: "", source_id: "",
};

function fromBusiness(b: Business): FormState {
  return {
    name: b.name, category: b.category, description: b.description ?? "", address: b.address ?? "", locality: b.locality ?? "",
    city: b.city ?? "", state: b.state ?? "", postal_code: b.postal_code ?? "", phone: b.phone ?? "", website: b.website ?? "",
    opening_hours: b.opening_hours ?? "", latitude: String(b.latitude), longitude: String(b.longitude), source_id: b.source?.id ? String(b.source.id) : "",
  };
}

export function BusinessFormDialog({
  open, onOpenChange, business, onSaved,
}: { open: boolean; onOpenChange: (o: boolean) => void; business?: Business; onSaved?: (b: Business) => void }) {
  const qc = useQueryClient();
  const region = useRegion();
  const { data: tax } = useTaxonomy();
  const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.get<Source[]>("/sources"), enabled: open });
  const [f, setF] = React.useState<FormState>(empty);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [dupes, setDupes] = React.useState<DuplicateCandidate[] | null>(null);

  // Reset the form each time the dialog opens (state adjusted during render, not in an effect).
  const [openedFor, setOpenedFor] = React.useState<{ open: boolean; business?: Business }>({ open: false });
  if (openedFor.open !== open || openedFor.business !== business) {
    setOpenedFor({ open, business });
    if (open) {
      setF(business ? fromBusiness(business) : empty);
      setErrors({});
      setDupes(null);
    }
  }

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: async (allowDuplicate: boolean) => {
      const nul = (v: string) => (v.trim() === "" ? null : v.trim());
      const body = {
        name: f.name.trim(), category: f.category, description: nul(f.description), address: nul(f.address), locality: nul(f.locality),
        city: nul(f.city), state: nul(f.state), postal_code: nul(f.postal_code), phone: nul(f.phone), website: nul(f.website),
        opening_hours: nul(f.opening_hours), latitude: Number(f.latitude), longitude: Number(f.longitude),
        source_id: f.source_id ? Number(f.source_id) : null,
      };
      if (business) return api.patch<Business>(`/businesses/${business.id}`, body);
      return api.post<Business>("/businesses", { ...body, region_id: region?.id ?? null, allow_duplicate: allowDuplicate });
    },
    onSuccess: (b) => {
      toast.success(business ? "Changes saved" : "Business added", {
        description: business && business.verification_status === "verified" ? "Edited records go back to “Needs review”." : undefined,
      });
      qc.invalidateQueries({ queryKey: ["businesses"] });
      qc.invalidateQueries({ queryKey: ["business", b.id] });
      qc.invalidateQueries({ queryKey: ["overview"] });
      onOpenChange(false);
      onSaved?.(b);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "possible_duplicate") {
        setDupes(err.details as DuplicateCandidate[]);
        return;
      }
      const fe = fieldErrors(err);
      setErrors(fe);
      if (!Object.keys(fe).length) toast.error(`Couldn’t save: ${errorMessage(err)}`);
    },
  });

  const point = f.latitude && f.longitude && !isNaN(+f.latitude) && !isNaN(+f.longitude) ? { lat: +f.latitude, lon: +f.longitude } : null;
  const center: [number, number] = region ? [region.center_lon, region.center_lat] : [78.6569, 11.1271];
  const valid = f.name.trim().length >= 2 && f.category && point;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={business ? "Edit business" : "Add a business"}
      description="Only enter details you can verify. Leave unknown fields blank rather than guessing."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          {dupes ? (
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(true)}>Add anyway</Button>
          ) : (
            <Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate(false)}>
              {business ? "Save changes" : "Add business"}
            </Button>
          )}
        </>
      }
    >
      {dupes && (
        <Notice tone="warning" className="mb-5" title="This looks like a business that’s already listed">
          <ul className="mt-1.5 space-y-1">
            {dupes.map((d) => (
              <li key={d.id} className="flex items-center gap-2">
                <AlertTriangle className="size-3.5 text-warning" />
                <a href={`/directory/${d.id}`} target="_blank" rel="noreferrer" className="font-medium text-ink underline-offset-2 hover:underline">{d.name}</a>
                <span className="text-muted">{metres(d.distance_m)} away, {Math.round(d.similarity * 100)}% name match</span>
              </li>
            ))}
          </ul>
          <p className="mt-2">Open the existing record to update it instead, or add this one if it’s genuinely a different business.</p>
        </Notice>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Business name" htmlFor="b-name" error={errors.name} required>
          <Input value={f.name} onChange={set("name")} maxLength={200} />
        </Field>
        <Field label="Category" htmlFor="b-category" error={errors.category} required>
          <NativeSelect value={f.category} onChange={set("category")}>
            <option value="">Choose a category</option>
            {tax?.industries.map((ind) => (
              <optgroup key={ind} label={ind}>
                {tax.categories.filter((c) => c.industry === ind).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </optgroup>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Address" htmlFor="b-address" error={errors.address} className="md:col-span-2">
          <Input value={f.address} onChange={set("address")} />
        </Field>
        <Field label="Locality" htmlFor="b-locality" error={errors.locality}><Input value={f.locality} onChange={set("locality")} /></Field>
        <Field label="Town or city" htmlFor="b-city" error={errors.city}><Input value={f.city} onChange={set("city")} /></Field>
        <Field label="State" htmlFor="b-state" error={errors.state}><Input value={f.state} onChange={set("state")} /></Field>
        <Field label="PIN code" htmlFor="b-pin" error={errors.postal_code} hint="Six digits"><Input inputMode="numeric" value={f.postal_code} onChange={set("postal_code")} /></Field>
        <Field label="Phone" htmlFor="b-phone" error={errors.phone}><Input type="tel" value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Website" htmlFor="b-web" error={errors.website} hint="Include https://"><Input type="url" value={f.website} onChange={set("website")} /></Field>
        <Field label="Opening hours" htmlFor="b-hours" error={errors.opening_hours} className="md:col-span-2" hint="As published by the business, for example Mo-Sa 09:00-21:00">
          <Input value={f.opening_hours} onChange={set("opening_hours")} />
        </Field>
        <Field label="Description" htmlFor="b-desc" error={errors.description} className="md:col-span-2">
          <Textarea value={f.description} onChange={set("description")} rows={3} />
        </Field>
        <Field label="Source" htmlFor="b-source" error={errors.source_id} className="md:col-span-2" hint="Where these details came from. Add new sources in Market Research.">
          <NativeSelect value={f.source_id} onChange={set("source_id")}>
            <option value="">Analyst entry (no published source)</option>
            {sources.data?.map((s) => <option key={s.id} value={s.id}>{s.organisation}: {s.title}</option>)}
          </NativeSelect>
        </Field>
        <div className="md:col-span-2">
          <p className="mb-1.5 text-[15px] font-medium text-ink-2">Location <span className="text-danger">*</span></p>
          <LocationPicker value={point} center={center} onChange={(p) => setF((s) => ({ ...s, latitude: String(p.lat), longitude: String(p.lon) }))} />
          <div className="mt-2 grid grid-cols-2 gap-3">
            <Field label="Latitude" htmlFor="b-lat" error={errors.latitude}><Input inputMode="decimal" value={f.latitude} onChange={set("latitude")} /></Field>
            <Field label="Longitude" htmlFor="b-lon" error={errors.longitude}><Input inputMode="decimal" value={f.longitude} onChange={set("longitude")} /></Field>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
