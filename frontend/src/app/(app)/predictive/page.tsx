"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, LineChart } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { Notice } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { useRegion } from "@/hooks/use-region";
import { api, ApiError, errorMessage } from "@/lib/api";
import { num } from "@/lib/format";
import type { MLModel } from "@/lib/types";

import { ForecastPanel } from "./_components/forecast-panel";
import { ModelDetail } from "./_components/model-detail";
import { ModelRegistry } from "./_components/model-registry";
import { PredictionsTable } from "./_components/predictions-table";
import type { ActivityDataset, TrainResult } from "./_components/types";

export default function PredictiveAnalyticsPage() {
  const region = useRegion();
  const can = useCan();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [trainError, setTrainError] = React.useState<{ message: string; insufficient: boolean } | null>(null);

  const models = useQuery({
    queryKey: ["ml-models", region?.id],
    enabled: !!region,
    queryFn: () => api.get<MLModel[]>("/ml/models", { region_id: region!.id }),
  });
  const dataset = useQuery({
    queryKey: ["ml-activity-dataset", region?.id],
    enabled: !!region,
    queryFn: () => api.get<ActivityDataset>("/ml/activity/dataset", { region_id: region!.id }),
  });

  const train = useMutation({
    mutationFn: () => api.post<TrainResult>("/ml/activity/train", undefined, { region_id: region!.id }),
    onMutate: () => setTrainError(null),
    onSuccess: (out) => {
      toast.success(`Model trained: version ${out.version}`);
      setSelectedId(out.model_id);
      qc.invalidateQueries({ queryKey: ["ml-models"] });
      qc.invalidateQueries({ queryKey: ["ml-predictions"] });
    },
    onError: (err) => {
      const insufficient = err instanceof ApiError && err.code === "insufficient_data";
      setTrainError({ message: errorMessage(err), insufficient });
      if (!insufficient) toast.error(`Couldn't train the model: ${errorMessage(err)}`);
    },
  });

  const list = models.data ?? [];
  const selected = list.find((m) => m.id === selectedId) ?? list.find((m) => m.is_active) ?? list[0];
  const ds = dataset.data;
  const short = ds ? ds.rows < ds.required : false;

  return (
    <>
      <PageHeader
        title="Predictive analytics"
        description="Machine learning estimates trained on this platform's own data, each tested against a simple baseline before you see it. Treat every output as an estimate."
      />

      <Tabs defaultValue="activity">
        <TabsList className="mb-5">
          <TabsTrigger value="activity"><Brain />Commercial activity model</TabsTrigger>
          <TabsTrigger value="forecast"><LineChart />Forecast a time series</TabsTrigger>
        </TabsList>

        <TabsContent value="activity" className="space-y-4">
          <Card>
            <CardBody className="pt-4 text-[15.5px] leading-6 text-ink-2">
              <p>
                The model asks: given the schools, banks, clinics, transport stops and other anchors in a ~500 m grid
                cell, how many retail and food businesses would we expect there? Cells far below the estimate may be
                worth investigating; cells far above may be crowded.
              </p>
              {dataset.isLoading ? (
                <Skeleton className="mt-2 h-5 w-72" />
              ) : ds ? (
                <p className="mt-1.5 text-[14.5px] text-muted">
                  Training data available for {region?.name}: {num(ds.rows)} grid cells with mapped businesses
                  ({num(ds.required)} needed). Demo records are excluded.
                </p>
              ) : dataset.isError ? (
                <p className="mt-1.5 text-[14.5px] text-danger">
                  Couldn’t check how much training data is available: {errorMessage(dataset.error)}{" "}
                  <Button variant="link" size="sm" onClick={() => dataset.refetch()}>Try again</Button>
                </p>
              ) : null}
            </CardBody>
          </Card>

          {trainError && (
            <Notice tone={trainError.insufficient ? "warning" : "danger"}
              title={trainError.insufficient ? "Not enough data to train a reliable model" : "Training failed"}>
              {trainError.message}
            </Notice>
          )}

          <div data-scout-panel="predictive.models">
          <ModelRegistry
            models={models.data}
            loading={models.isLoading}
            error={models.isError ? models.error : null}
            onRetry={() => models.refetch()}
            areaName={region?.name}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
            action={
              can("analyst") && region ? (
                <Button size="sm" onClick={() => train.mutate()} loading={train.isPending}
                  title={short ? "There may not be enough grid cells yet; the server will explain if so." : undefined}>
                  <Brain />{list.length ? "Train a new version" : "Train model"}
                </Button>
              ) : undefined
            }
          />
          </div>

          {train.isPending && (
            <Notice>Training compares three algorithms with cross-validation, then scores the winner on held-out cells. This can take up to a minute.</Notice>
          )}

          {selected && <ModelDetail model={selected} />}

          <PredictionsTable regionId={region?.id} hasModels={list.length > 0} />
        </TabsContent>

        <TabsContent value="forecast" data-scout-panel="predictive.forecast">
          <ForecastPanel />
        </TabsContent>
      </Tabs>
    </>
  );
}
