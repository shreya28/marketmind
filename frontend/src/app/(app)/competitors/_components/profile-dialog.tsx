"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { VerificationBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { Switch } from "@/components/ui/misc";
import { Notice } from "@/components/ui/states";
import { api, errorMessage, fieldErrors } from "@/lib/api";
import { metres } from "@/lib/format";
import type { CompetitorProfile } from "@/lib/types";

import { NotAvailable, PRESENCE_KEYS, PRICE_LEVELS, PriceLevel, type CompetitorRow } from "./shared";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));

function ItemList({ items }: { items: string[] }) {
  if (!items.length) return <NotAvailable />;
  return <ul className="list-disc space-y-0.5 pl-5 text-[15.5px] text-ink">{items.map((s) => <li key={s}>{s}</li>)}</ul>;
}

/** View or edit a competitor's profile. Fields left blank stay "Not available". Mount only while open. */
export function ProfileDialog({ row, canEdit, onClose }: { row: CompetitorRow; canEdit: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [strengths, setStrengths] = React.useState(row.strengths.join("\n"));
  const [weaknesses, setWeaknesses] = React.useState(row.weaknesses.join("\n"));
  const [products, setProducts] = React.useState(row.products_services.join("\n"));
  const [price, setPrice] = React.useState(row.price_level ? String(row.price_level) : "");
  const [priceVerified, setPriceVerified] = React.useState(row.price_verified);
  const [value, setValue] = React.useState(row.positioning_value?.toString() ?? "");
  const [range, setRange] = React.useState(row.positioning_range?.toString() ?? "");
  const [notes, setNotes] = React.useState(row.notes ?? "");
  const [presence, setPresence] = React.useState<Record<string, unknown>>(() => {
    // website_listed is derived from the directory record; it is not stored on the profile.
    const { website_listed: _derived, ...rest } = row.online_presence ?? {};
    void _derived;
    return rest;
  });

  const save = useMutation({
    mutationFn: () =>
      api.put<CompetitorProfile>(`/competitors/${row.business_id}/profile`, {
        strengths: lines(strengths).slice(0, 12),
        weaknesses: lines(weaknesses).slice(0, 12),
        products_services: lines(products).slice(0, 20),
        price_level: price ? Number(price) : null,
        price_verified: price ? priceVerified : false,
        online_presence: presence,
        positioning_value: numOrNull(value),
        positioning_range: numOrNull(range),
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["competitors"] });
      qc.invalidateQueries({ queryKey: ["competitors-compare"] });
      toast.success(`Profile saved for ${row.name}`);
      onClose();
    },
    onError: (err) => toast.error(`Couldn't save: ${errorMessage(err)}`),
  });
  const errs = fieldErrors(save.error);

  const header = (
    <div className="mb-5 grid gap-3 rounded-[12px] border border-line bg-surface-2 p-4 text-[15px] sm:grid-cols-2">
      <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
        <Badge tone="outline">{row.category_label}</Badge>
        <VerificationBadge status={row.verification_status} />
        {row.locality && <span className="text-muted">{row.locality}</span>}
        {row.distance_m !== undefined && <span className="tabular text-muted">{metres(row.distance_m)} from the chosen place</span>}
      </div>
      <div>
        <p className="text-[14px] text-muted">Website</p>
        {row.website ? (
          <a href={row.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-primary hover:underline">
            {row.website.replace(/^https?:\/\//, "")}<ExternalLink className="size-3 shrink-0" aria-label="Opens in a new tab" />
          </a>
        ) : <NotAvailable />}
      </div>
      <div>
        <p className="text-[14px] text-muted">Opening hours</p>
        {row.opening_hours ? <p className="text-ink">{row.opening_hours}</p> : <NotAvailable />}
      </div>
      <p className="text-[14px] text-muted sm:col-span-2">Website and opening hours come from the directory record, not this profile.</p>
    </div>
  );

  if (!canEdit) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title={row.name} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
        {header}
        <dl className="grid gap-4 sm:grid-cols-2">
          <div><dt className="mb-1 text-[14.5px] font-medium text-ink-2">Strengths</dt><dd><ItemList items={row.strengths} /></dd></div>
          <div><dt className="mb-1 text-[14.5px] font-medium text-ink-2">Weaknesses</dt><dd><ItemList items={row.weaknesses} /></dd></div>
          <div><dt className="mb-1 text-[14.5px] font-medium text-ink-2">Products and services</dt><dd><ItemList items={row.products_services} /></dd></div>
          <div><dt className="mb-1 text-[14.5px] font-medium text-ink-2">Price level</dt><dd><PriceLevel level={row.price_level} verified={row.price_verified} /></dd></div>
          <div><dt className="mb-1 text-[14.5px] font-medium text-ink-2">Value positioning</dt><dd className="tabular">{row.positioning_value ?? <NotAvailable />}</dd></div>
          <div><dt className="mb-1 text-[14.5px] font-medium text-ink-2">Range positioning</dt><dd className="tabular">{row.positioning_range ?? <NotAvailable />}</dd></div>
          <div className="sm:col-span-2">
            <dt className="mb-1 text-[14.5px] font-medium text-ink-2">Online presence</dt>
            <dd className="flex flex-wrap gap-1.5">
              {PRESENCE_KEYS.map((k) => {
                const v = presence[k.key];
                return <Badge key={k.key} tone={v === true ? "success" : v === false ? "neutral" : "outline"}>{k.label}: {v === true ? "Yes" : v === false ? "No" : "Not available"}</Badge>;
              })}
            </dd>
          </div>
          <div className="sm:col-span-2"><dt className="mb-1 text-[14.5px] font-medium text-ink-2">Notes</dt><dd className="whitespace-pre-line text-[15.5px]">{row.notes || <NotAvailable />}</dd></div>
        </dl>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={row.has_profile ? `Edit profile: ${row.name}` : `Create profile: ${row.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>Save profile</Button>
        </>
      }
    >
      {header}
      <Notice className="mb-5">
        Record only what you have checked. Leave anything unknown blank: it will show as Not available. Nothing is estimated or filled in for you.
      </Notice>
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Strengths" htmlFor="cp-strengths" hint="One per line, up to 12." error={errs.strengths}>
          <Textarea rows={4} value={strengths} onChange={(e) => setStrengths(e.target.value)} />
        </Field>
        <Field label="Weaknesses" htmlFor="cp-weaknesses" hint="One per line, up to 12." error={errs.weaknesses}>
          <Textarea rows={4} value={weaknesses} onChange={(e) => setWeaknesses(e.target.value)} />
        </Field>
        <Field label="Products and services" htmlFor="cp-products" hint="One per line, up to 20." error={errs.products_services} className="md:col-span-2">
          <Textarea rows={3} value={products} onChange={(e) => setProducts(e.target.value)} />
        </Field>
        <Field label="Price level" htmlFor="cp-price" error={errs.price_level}>
          <NativeSelect value={price} onChange={(e) => setPrice(e.target.value)}>
            <option value="">Not known</option>
            {PRICE_LEVELS.map((p) => <option key={p.value} value={p.value}>{p.symbol} {p.label}</option>)}
          </NativeSelect>
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-[15px] font-medium text-ink-2" id="cp-verified-label">Verified price</span>
          <div className="flex h-9 items-center gap-2.5">
            <Switch aria-labelledby="cp-verified-label" checked={!!price && priceVerified} disabled={!price} onCheckedChange={setPriceVerified} />
            <span className="text-[14.5px] text-muted">{price ? "Checked against observed prices or a menu" : "Set a price level first"}</span>
          </div>
        </div>
        <Field label="Value positioning" htmlFor="cp-value" hint="0 (basic) to 10 (premium experience). Your judgement; blank if unknown." error={errs.positioning_value}>
          <Input type="number" min={0} max={10} step={0.5} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <Field label="Range positioning" htmlFor="cp-range" hint="0 (narrow, specialist) to 10 (very wide range). Blank if unknown." error={errs.positioning_range}>
          <Input type="number" min={0} max={10} step={0.5} inputMode="decimal" value={range} onChange={(e) => setRange(e.target.value)} />
        </Field>
        <fieldset className="md:col-span-2">
          <legend className="mb-2 text-[15px] font-medium text-ink-2">Online presence</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {PRESENCE_KEYS.map((k) => {
              const v = presence[k.key];
              return (
                <label key={k.key} className="flex items-center justify-between gap-3 rounded-[10px] border border-line px-3 py-1.5 text-[15px] text-ink-2">
                  {k.label}
                  <NativeSelect className="w-36" value={v === true ? "yes" : v === false ? "no" : ""}
                    onChange={(e) => {
                      const next = { ...presence };
                      if (e.target.value === "") delete next[k.key];
                      else next[k.key] = e.target.value === "yes";
                      setPresence(next);
                    }}>
                    <option value="">Not checked</option>
                    <option value="yes">Present</option>
                    <option value="no">Not found</option>
                  </NativeSelect>
                </label>
              );
            })}
          </div>
        </fieldset>
        <Field label="Notes" htmlFor="cp-notes" error={errs.notes} className="md:col-span-2" hint="Where the observations came from, and when.">
          <Textarea rows={3} value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
