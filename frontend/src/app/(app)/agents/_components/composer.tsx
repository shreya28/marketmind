"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Play } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { useRegion } from "@/hooks/use-region";
import { api, errorMessage, fieldErrors } from "@/lib/api";

/** Example requests for the chosen area. Phrased as questions or tasks; none of them asserts a fact about the market. */
const examples = (place: string, area: string) => [
  `Is a supermarket viable in ${place} with ₹25 lakh investment?`,
  `Who are the competitors for a pharmacy in ${place}?`,
  `Prepare a SWOT for opening a restaurant in ${place}`,
  `Summarise the market structure of ${area}`,
  "What do the uploaded documents say about customer spending?",
  "Check database health and look for duplicate records",
];

export function Composer({ onStarted }: { onStarted: (id: number) => void }) {
  const can = useCan();
  const region = useRegion();
  const place = region?.district ?? "Madurai"; // with the whole state chosen, an example still needs a place
  const qc = useQueryClient();
  const [request, setRequest] = React.useState("");
  const ref = React.useRef<HTMLTextAreaElement>(null);

  const start = useMutation({
    mutationFn: (text: string) => api.post<{ id: number; status: string }>("/agents/runs", { request: text, region_id: region?.id }),
    onSuccess: (r) => {
      toast.success("Analysis started");
      setRequest("");
      onStarted(r.id);
      qc.invalidateQueries({ queryKey: ["agent-runs"] });
    },
    onError: (err) => toast.error(`Couldn't start: ${errorMessage(err)}`),
  });

  const trimmed = request.trim();
  const errors = fieldErrors(start.error);
  const tooShort = trimmed.length > 0 && trimmed.length < 5;

  if (!can("analyst")) {
    return (
      <Card>
        <CardHeader title="New analysis" />
        <CardBody>
          <Notice>You have view access. Ask an analyst or administrator to start an analysis; you can follow every run below.</Notice>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="New analysis"
        description="Describe what you want to know in plain words. The supervisor plans which specialist agents to run."
      />
      <CardBody>
        <form
          className="space-y-3"
          onSubmit={(e) => { e.preventDefault(); if (trimmed.length >= 5) start.mutate(trimmed); }}
        >
          <Field
            label="Request"
            htmlFor="agent-request"
            error={errors.request ?? (tooShort ? "Write at least 5 characters." : undefined)}
            hint="Mention the type of business, the place and any figures you already know, such as investment or rent. Anything you leave out is filled with labelled assumptions."
          >
            <Textarea
              ref={ref}
              value={request}
              rows={4}
              maxLength={2000}
              onChange={(e) => setRequest(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && trimmed.length >= 5) { e.preventDefault(); start.mutate(trimmed); }
              }}
            />
          </Field>
          <div>
            <p className="mb-1.5 text-[14.5px] text-muted">Try an example</p>
            <div className="flex flex-wrap gap-1.5">
              {examples(place, region?.name ?? place).map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => { setRequest(ex); ref.current?.focus(); }}
                  className="cursor-pointer rounded-full border border-line bg-surface-2 px-2.5 py-1 text-left text-[14.5px] leading-5 text-ink-2 transition-colors hover:border-primary/40 hover:bg-primary-soft hover:text-ink"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={trimmed.length < 5} loading={start.isPending}><Play />Start analysis</Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
