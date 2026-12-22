import type { LucideIcon } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

import { InfoTip } from "./ui/misc";

export function Kpi({
  label, value, sub, icon: Icon, info, className, accent,
}: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: LucideIcon; info?: React.ReactNode;
  className?: string; accent?: boolean;
}) {
  return (
    <div className={cn("rounded-[14px] border border-line bg-surface px-4 py-3.5 shadow-sm", accent && "border-primary/25 bg-primary-soft/40", className)}>
      <div className="flex items-center gap-1.5 text-[14.5px] font-medium text-muted">
        {Icon && <Icon className="size-3.5" />}
        {label}
        {info && <InfoTip>{info}</InfoTip>}
      </div>
      <div className="tabular mt-1.5 font-display text-[28px] leading-none text-ink">{value}</div>
      {sub && <div className="mt-1.5 text-[14.5px] leading-5 text-muted">{sub}</div>}
    </div>
  );
}
