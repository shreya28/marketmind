import { AlertTriangle, type LucideIcon } from "lucide-react";
import * as React from "react";

import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

import { Button } from "./button";

export function EmptyState({
  icon: Icon, title, children, action, className,
}: { icon?: LucideIcon; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div data-scout-empty="" className={cn("mx-auto flex max-w-md flex-col items-center text-center", className)}>
      {Icon && (
        <div className="contours mb-4 grid size-14 place-items-center rounded-full border border-line bg-surface-2 text-primary">
          <Icon className="size-6" />
        </div>
      )}
      <h3 className="font-display text-lg text-ink">{title}</h3>
      {children && <p className="mt-1.5 text-[15.5px] leading-6 text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn("flex items-start gap-3 rounded-[12px] border border-danger/25 bg-danger-soft px-4 py-3", className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />
      <div className="flex-1 text-[15.5px]">
        <p className="font-medium text-danger">This couldn’t be loaded.</p>
        <p className="mt-0.5 text-ink-2">{errorMessage(error)}</p>
      </div>
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Notice({
  tone = "info", title, children, className,
}: { tone?: "info" | "warning" | "danger" | "success"; title?: string; children: React.ReactNode; className?: string }) {
  const tones = {
    info: "border-primary/20 bg-primary-soft/60",
    warning: "border-warning/25 bg-warning-soft",
    danger: "border-danger/25 bg-danger-soft",
    success: "border-success/25 bg-success-soft",
  }[tone];
  return (
    <div className={cn("rounded-[12px] border px-4 py-3 text-[15.5px] leading-6 text-ink-2", tones, className)}>
      {title && <p className="font-medium text-ink">{title}</p>}
      {children}
    </div>
  );
}
