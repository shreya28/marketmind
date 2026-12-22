import * as React from "react";

import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  // min-w-0: a card in a grid or flex row may shrink below its content width instead of widening the page.
  return <div className={cn("min-w-0 rounded-[14px] border border-line bg-surface shadow-sm", className)} {...props} />;
}

export function CardHeader({
  title, description, action, className, icon,
}: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string; icon?: React.ReactNode }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-5 pt-4 pb-3", className)}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ink">
          {icon && <span className="text-muted [&_svg]:size-4">{icon}</span>}
          {title}
        </h2>
        {description && <p className="mt-0.5 text-[15px] leading-5 text-muted">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 pb-5", className)} {...props} />;
}
