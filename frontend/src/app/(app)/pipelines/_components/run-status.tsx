import { CheckCircle2, Clock3, ShieldAlert, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { PipelineRun } from "@/lib/types";

const RUN_STATUS: Record<PipelineRun["status"], { label: string; tone: "success" | "warning" | "danger" | "primary"; icon: typeof CheckCircle2 }> = {
  succeeded: { label: "Succeeded", tone: "success", icon: CheckCircle2 },
  partial: { label: "Partial", tone: "warning", icon: ShieldAlert },
  failed: { label: "Failed", tone: "danger", icon: XCircle },
  running: { label: "Running", tone: "primary", icon: Clock3 },
};

export function RunStatusBadge({ status }: { status: PipelineRun["status"] | null | undefined }) {
  if (!status) return <Badge tone="outline">Not run yet</Badge>;
  const s = RUN_STATUS[status] ?? { label: status, tone: "primary" as const, icon: Clock3 };
  const Icon = s.icon;
  return (
    <Badge tone={s.tone}>
      <Icon className={status === "running" ? "animate-pulse" : undefined} />
      {s.label}
    </Badge>
  );
}

export const anyRunning = (runs: (PipelineRun | null | undefined)[] | undefined) =>
  !!runs?.some((r) => r?.status === "running");
