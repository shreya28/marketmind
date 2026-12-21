import * as React from "react";

import { cn } from "@/lib/utils";

/** Page title block. The serif title is the one typographic flourish per page. */
export function PageHeader({
  title, description, actions, className, meta,
}: { title: string; description?: React.ReactNode; actions?: React.ReactNode; className?: string; meta?: React.ReactNode }) {
  return (
    <header className={cn("mb-6 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0 max-w-3xl">
        <h1 className="font-display text-[30px] leading-[1.15] font-normal tracking-[-0.01em] text-ink md:text-[34px]">{title}</h1>
        {description && <p className="mt-2 text-[14.5px] leading-6 text-muted">{description}</p>}
        {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
