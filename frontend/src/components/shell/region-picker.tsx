"use client";

import * as P from "@radix-ui/react-popover";
import { Check, ChevronDown, MapPin, Search } from "lucide-react";
import * as React from "react";

import { Skeleton } from "@/components/ui/misc";
import { setRegion, useRegion, useRegions } from "@/hooks/use-region";
import { num } from "@/lib/format";
import type { Region } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Match on any part of the name, ignoring case and spaces ("kanya kumari" finds Kanniyakumari's slug too). */
export function matchRegions(regions: Region[], q: string): Region[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const needle = norm(q);
  return needle ? regions.filter((r) => norm(r.name).includes(needle)) : regions;
}

/** Header control that sets the study area for the whole app. Arrow keys, Enter and Escape all work. */
export function RegionPicker() {
  const { data: regions } = useRegions();
  const region = useRegion();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState(0);
  const list = React.useRef<HTMLUListElement>(null);
  const shown = React.useMemo(() => matchRegions(regions ?? [], q), [regions, q]);

  React.useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  if (!region || !regions) return <Skeleton className="h-9 w-44" />;

  function toggle(o: boolean) {
    setOpen(o);
    setQ("");
    setActive(o ? Math.max(0, regions!.findIndex((r) => r.id === region!.id)) : 0);
  }
  function choose(r: Region | undefined) {
    if (!r) return;
    setRegion(r.slug);
    toggle(false);
  }

  return (
    <P.Root open={open} onOpenChange={toggle}>
      <P.Trigger
        data-testid="region-picker"
        aria-label={`Study area: ${region.name}. Change it`}
        className="flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3 text-[15px] font-medium text-ink transition-colors hover:bg-surface-2"
      >
        <MapPin className="size-4 shrink-0 text-primary" />
        <span className="truncate">{region.kind === "state" ? `All ${region.name}` : region.name}</span>
        <ChevronDown className="size-4 shrink-0 text-muted" />
      </P.Trigger>
      <P.Portal>
        <P.Content align="start" sideOffset={6} className="z-50 w-[min(340px,calc(100vw-1.5rem))] rounded-[14px] border border-line bg-surface shadow-lg focus:outline-none">
          <div className="relative border-b border-line p-2">
            <Search className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted" />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls="region-list"
              aria-activedescendant={shown[active] ? `region-${shown[active].id}` : undefined}
              aria-label="Find a district"
              placeholder="Find a district"
              value={q}
              onChange={(e) => { setQ(e.target.value); setActive(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, shown.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
                if (e.key === "Enter") { e.preventDefault(); choose(shown[active]); }
              }}
              className="h-10 w-full rounded-[10px] bg-sunken pr-3 pl-9 text-[15.5px] text-ink placeholder:text-muted focus:outline-2 focus:outline-primary"
            />
          </div>
          <ul ref={list} id="region-list" role="listbox" aria-label="Study areas" className="max-h-[min(420px,60vh)] overflow-y-auto p-1.5">
            {shown.length === 0 && <li className="px-3 py-3 text-[15px] text-muted">No district by that name in Tamil Nadu.</li>}
            {shown.map((r, i) => (
              <li
                key={r.id}
                id={`region-${r.id}`}
                role="option"
                aria-selected={r.id === region.id}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(r)}
                className={cn("flex cursor-pointer items-center gap-2 rounded-[9px] px-2.5 py-2 text-[15.5px] text-ink", i === active && "bg-sunken", r.kind === "state" && "font-semibold")}
              >
                <Check className={cn("size-4 shrink-0 text-primary", r.id !== region.id && "invisible")} />
                <span className="flex-1 truncate">{r.kind === "state" ? `All ${r.name}` : r.name}</span>
                <span className="tabular text-[14px] font-normal text-muted">{num(r.businesses)}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-4 py-2.5 text-[14px] text-muted">Numbers are mapped businesses, not every business that exists.</p>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
