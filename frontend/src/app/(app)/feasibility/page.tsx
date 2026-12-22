"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Calculator, Save } from "lucide-react";
import { useSearchParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { useRegion } from "@/hooks/use-region";
import { api, ApiError, errorMessage, fieldErrors } from "@/lib/api";
import { titleCase } from "@/lib/format";
import type { FeasibilityAssessment, FeasibilityInputs, FeasibilityResult } from "@/lib/types";

import { DEFAULTS, type FormValues, fromInputs, GROUPS, toInputs } from "./_components/form-model";
import { InputsForm } from "./_components/inputs-form";
import type { Place } from "./_components/place-search";
import { Results } from "./_components/results";
import { SavedList } from "./_components/saved-list";
import { scoutSignal } from "@/components/scout/bus";

/** Field errors from a 422, plus any model-level message (which has no field) under `_form`. */
function formErrors(err: unknown): Record<string, string> {
  const out = fieldErrors(err);
  if (err instanceof ApiError && Array.isArray(err.details)) {
    const general = (err.details as { field?: string; message?: string }[]).filter((d) => !d.field && d.message);
    if (general.length) out._form = general.map((d) => d.message!.replace(/^Value error, /, "")).join(" ");
  }
  return out;
}

function validate(v: FormValues): Record<string, string> {
  const e: Record<string, string> = {};
  if (v.business_type.trim().length < 2) e.business_type = "Enter the type of business, at least 2 characters.";
  if (v.location_label.trim().length < 2) e.location_label = "Name the location, at least 2 characters.";
  for (const g of GROUPS) {
    for (const f of g.fields) {
      const raw = v[f.key].trim();
      if (raw === "" || !Number.isFinite(Number(raw))) e[f.key] = "Enter a number.";
      else if (Number(raw) < 0) e[f.key] = "Cannot be negative.";
      else if (f.max !== undefined && Number(raw) > f.max) e[f.key] = `At most ${f.max}.`;
    }
  }
  return e;
}

export default function FeasibilityPage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-96" />}>
      <Feasibility />
    </React.Suspense>
  );
}

/** A point sent from the map (?lat=&lon=&category=), if the parameters are valid. */
function placeFromParams(params: URLSearchParams): { place: Place; category: string | null } | null {
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  if (!params.get("lat") || !params.get("lon") || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const category = params.get("category");
  return {
    place: { name: "Point picked on the map", place_type: "map point", latitude: lat, longitude: lon },
    category: category && /^[a-z_]{2,40}$/.test(category) ? category : null,
  };
}

function Feasibility() {
  const params = useSearchParams();
  const fromMap = React.useMemo(() => placeFromParams(params), [params]);
  const can = useCan();
  const canEdit = can("analyst");
  const region = useRegion();
  const qc = useQueryClient();

  // Values arriving from the map only seed the form; the user still names the location and checks every figure.
  const [values, setValues] = React.useState<FormValues>(() =>
    fromMap?.category ? { ...DEFAULTS, business_type: titleCase(fromMap.category) } : DEFAULTS,
  );
  const [place, setPlace] = React.useState<Place | null>(() => fromMap?.place ?? null);
  const [clientErrors, setClientErrors] = React.useState<Record<string, string>>({});
  const [result, setResult] = React.useState<FeasibilityResult | null>(null);
  const [calculated, setCalculated] = React.useState<{ inputs: FeasibilityInputs; key: string } | null>(null);
  const [openId, setOpenId] = React.useState<number | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [title, setTitle] = React.useState("");

  const stale = !!calculated && calculated.key !== JSON.stringify(values);

  const calc = useMutation({
    mutationFn: (v: { inputs: FeasibilityInputs; key: string }) => api.post<FeasibilityResult>("/feasibility/calculate", v.inputs),
    onSuccess: (r, v) => {
      setResult(r);
      setCalculated(v);
      setOpenId(null);
      scoutSignal("feasibility:calculated");
    },
    onError: (err) => toast.error(`Couldn't calculate: ${errorMessage(err)}`),
  });

  const save = useMutation({
    mutationFn: () =>
      api.post<FeasibilityAssessment>("/feasibility", {
        title: title.trim(),
        inputs: calculated!.inputs,
        region_id: region?.id ?? null,
        latitude: place?.latitude ?? null,
        longitude: place?.longitude ?? null,
      }),
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ["feasibility"] });
      toast.success("Assessment saved");
      setOpenId(a.id);
      setResult(a.results);
      setSaving(false);
    },
    onError: (err) => toast.error(`Couldn't save: ${errorMessage(err)}`),
  });

  function submit() {
    const e = validate(values);
    setClientErrors(e);
    if (Object.keys(e).length) {
      toast.error("Some fields need attention.");
      return;
    }
    calc.mutate({ inputs: toInputs(values), key: JSON.stringify(values) });
  }

  function openSaved(a: FeasibilityAssessment) {
    const v = fromInputs(a.inputs);
    setValues(v);
    setResult(a.results);
    setCalculated({ inputs: a.inputs, key: JSON.stringify(v) });
    setPlace(a.latitude !== null && a.longitude !== null
      ? { name: a.location_label, place_type: "saved location", latitude: a.latitude, longitude: a.longitude }
      : null);
    setOpenId(a.id);
    setClientErrors({});
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast.success(`Opened “${a.title}”`);
  }

  const errors = { ...formErrors(calc.error), ...clientErrors };

  return (
    <>
      <PageHeader
        title="Feasibility analysis"
        description="Test whether a business could pay back its investment. Enter your own costs and revenue drivers; the server runs a deterministic calculation across three scenarios."
        actions={canEdit && result ? (
          <Button onClick={() => { setTitle(`${values.business_type.trim()} at ${values.location_label.trim()}`.slice(0, 200)); setSaving(true); }}
            disabled={stale || !calculated}>
            <Save />Save assessment
          </Button>
        ) : undefined}
      />

      <div className="grid items-start gap-4 xl:grid-cols-[440px_minmax(0,1fr)]">
        <div className="xl:sticky xl:top-4" data-scout-panel="feasibility.inputs">
          <InputsForm
            values={values}
            onChange={(k, v) => { setValues((cur) => ({ ...cur, [k]: v })); setClientErrors((cur) => { const n = { ...cur }; delete n[k]; return n; }); }}
            place={place}
            onPlace={(p) => {
              setPlace(p);
              if (p && !values.location_label.trim()) setValues((cur) => ({ ...cur, location_label: p.name }));
            }}
            errors={errors}
            onSubmit={submit}
            onReset={() => { setValues(DEFAULTS); setPlace(null); setClientErrors({}); }}
            calculating={calc.isPending}
            stale={stale}
          />
        </div>

        <div className="min-w-0" data-scout-panel="feasibility.results">
          {calc.isPending && !result ? (
            <div className="space-y-4">
              <Skeleton className="h-28 rounded-[14px]" />
              <div className="grid gap-3 lg:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-80 rounded-[14px]" />)}</div>
              <Skeleton className="h-72 rounded-[14px]" />
            </div>
          ) : result ? (
            <>
              {stale && (
                <div className="mb-4 rounded-[12px] border border-warning/25 bg-warning-soft px-4 py-2.5 text-[15px] text-ink-2">
                  These results are for the previous inputs. Recalculate to update them{canEdit ? " before saving" : ""}.
                </div>
              )}
              <Results result={result} />
            </>
          ) : calc.isError && !Object.keys(formErrors(calc.error)).length ? (
            <ErrorState error={calc.error} onRetry={submit} />
          ) : (
            <Card className="py-16">
              <EmptyState icon={Calculator} title="No results yet" action={<Button onClick={submit} loading={calc.isPending}><Calculator />Calculate</Button>}>
                Replace the illustrative defaults with your own figures, then calculate to see three scenarios, cash flow, costs and sensitivity.
              </EmptyState>
            </Card>
          )}
        </div>
      </div>

      <div className="mt-6" data-scout-panel="feasibility.saved">
        <SavedList canEdit={canEdit} openId={openId} onOpen={openSaved} />
      </div>

      <Dialog
        open={saving}
        onOpenChange={setSaving}
        title="Save assessment"
        description="Saves the inputs and results exactly as last calculated."
        footer={
          <>
            <Button variant="secondary" onClick={() => setSaving(false)}>Cancel</Button>
            <Button loading={save.isPending} disabled={title.trim().length < 3} onClick={() => save.mutate()}>Save assessment</Button>
          </>
        }
      >
        <form onSubmit={(e) => { e.preventDefault(); if (title.trim().length >= 3) save.mutate(); }} className="space-y-3">
          <Field label="Title" htmlFor="fz-save-title" required error={fieldErrors(save.error).title} hint="At least 3 characters.">
            <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </Field>
          {place && <p className="tabular text-[14.5px] text-muted">Map location attached: {place.latitude.toFixed(4)}, {place.longitude.toFixed(4)}</p>}
        </form>
      </Dialog>
    </>
  );
}
