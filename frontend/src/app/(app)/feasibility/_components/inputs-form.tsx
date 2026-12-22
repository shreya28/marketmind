"use client";

import { Calculator, MapPin, RotateCcw } from "lucide-react";
import * as React from "react";

import { EvidenceBadge } from "@/components/evidence";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Label } from "@/components/ui/form";
import { inrCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

import { DEFAULTS, type FieldDef, type FormValues, GROUPS } from "./form-model";
import { type Place, PlaceSearch } from "./place-search";

const ILLUSTRATIVE = "Illustrative default — replace with your figures";

export function InputsForm({
  values, onChange, place, onPlace, errors, onSubmit, onReset, calculating, stale,
}: {
  values: FormValues;
  onChange: (k: keyof FormValues, v: string) => void;
  place: Place | null;
  onPlace: (p: Place | null) => void;
  errors: Record<string, string>;
  onSubmit: () => void;
  onReset: () => void;
  calculating: boolean;
  stale: boolean;
}) {
  const illustrativeCount = GROUPS.flatMap((g) => g.fields).filter((f) => values[f.key] === DEFAULTS[f.key]).length;

  return (
    <Card>
      <CardHeader
        title="Assumptions"
        description="Your figures drive every result. Nothing here is looked up or estimated for you."
        action={<EvidenceBadge type="assumption" />}
      />
      <CardBody>
        {illustrativeCount > 0 && (
          <div className="mb-5 rounded-[10px] border border-warning/25 bg-warning-soft px-3.5 py-2.5 text-[15px] leading-5 text-ink-2">
            <span className="tabular font-medium text-ink">{illustrativeCount}</span> {illustrativeCount === 1 ? "field still holds an" : "fields still hold an"} illustrative
            default for a small supermarket. These are placeholders, not market data. Replace them with your own quotes and estimates.
          </div>
        )}
        <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); onSubmit(); }} noValidate>
          <fieldset className="space-y-4">
            <legend className="mb-1 text-[16px] font-semibold text-ink">Business and location</legend>
            <Field label="Business type" htmlFor="fz-business_type" required error={errors.business_type}
              hint={values.business_type === DEFAULTS.business_type ? ILLUSTRATIVE : undefined}>
              <Input value={values.business_type} maxLength={80} onChange={(e) => onChange("business_type", e.target.value)} />
            </Field>
            <Field label="Location label" htmlFor="fz-location_label" required error={errors.location_label}
              hint="How you will refer to the site, for example the street or locality.">
              <Input value={values.location_label} maxLength={200} onChange={(e) => onChange("location_label", e.target.value)} />
            </Field>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="fz-place" className="text-[15px] font-medium text-ink-2">Map location</label>
              <PlaceSearch id="fz-place" value={place} onChange={onPlace} />
              <p className="text-[14.5px] leading-5 text-muted">
                {place ? (
                  <span className="tabular inline-flex items-center gap-1"><MapPin className="size-3" />Saved with the assessment at {place.latitude.toFixed(4)}, {place.longitude.toFixed(4)}</span>
                ) : "Optional. Attaches coordinates when you save; it does not change the calculation."}
              </p>
            </div>
          </fieldset>

          {GROUPS.map((g) => (
            <fieldset key={g.title} className="space-y-4 border-t border-line pt-5">
              <legend className="sr-only">{g.title}</legend>
              <div aria-hidden>
                <p className="text-[16px] font-semibold text-ink">{g.title}</p>
                <p className="text-[14.5px] text-muted">{g.description}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {g.fields.map((f) => (
                  <NumberField key={f.key} def={f} value={values[f.key]} error={errors[f.key]} onChange={(v) => onChange(f.key, v)} />
                ))}
              </div>
            </fieldset>
          ))}

          {errors._form && <p className="text-[15px] text-danger" role="alert">{errors._form}</p>}

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
            <Button type="submit" loading={calculating}><Calculator />{stale ? "Recalculate" : "Calculate"}</Button>
            <Button type="button" variant="ghost" onClick={onReset}><RotateCcw />Reset to defaults</Button>
            {stale && <span className="text-[14.5px] text-warning">Inputs changed since the last calculation.</span>}
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function NumberField({ def, value, error, onChange }: { def: FieldDef; value: string; error?: string; onChange: (v: string) => void }) {
  const id = `fz-${def.key}`;
  const isDefault = value === DEFAULTS[def.key];
  const n = Number(value);
  const formatted = value !== "" && Number.isFinite(n) && def.kind === "inr" && n >= 1000 ? inrCompact(n) : null;
  const describedBy = error ? `${id}-error` : def.hint || isDefault ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{def.label}</Label>
      <div className="relative">
        {def.kind === "inr" && <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[15px] text-muted" aria-hidden>₹</span>}
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={def.min ?? 0}
          max={def.max}
          step={def.step ?? (def.kind === "inr" ? 500 : 1)}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className={cn("tabular text-right", def.kind === "inr" && "pl-7", (def.kind === "pct" || formatted) && "pr-16")}
        />
        <span className="tabular pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[14px] text-muted" aria-hidden>
          {def.kind === "pct" ? "%" : formatted}
        </span>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-[14.5px] text-danger" role="alert">{error}</p>
      ) : def.hint || isDefault ? (
        <p id={`${id}-hint`} className="flex flex-col text-[14.5px] leading-5 text-muted">
          {def.hint && <span>{def.hint}</span>}
          {isDefault && <span className="text-warning">{ILLUSTRATIVE}</span>}
        </p>
      ) : null}
    </div>
  );
}
