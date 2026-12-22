"use client";

import { useQuery } from "@tanstack/react-query";
import { MapPin, Search, X } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Spinner } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { titleCase } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface Place { name: string; place_type: string; latitude: number; longitude: number }

/** Search the gazetteer (GET /geo/places/search) and pick one place. */
export function PlaceSearch({
  value, onChange, id = "place-search", className,
}: { value: Place | null; onChange: (p: Place | null) => void; id?: string; className?: string }) {
  const [text, setText] = React.useState("");
  const [debounced, setDebounced] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const q = useQuery({
    queryKey: ["places-search", debounced],
    enabled: debounced.length >= 2,
    queryFn: () => api.get<{ results: Place[] }>("/geo/places/search", { q: debounced }),
    staleTime: 5 * 60_000,
  });
  const results = q.data?.results ?? [];

  function pick(p: Place) {
    onChange(p);
    setText("");
    setOpen(false);
  }

  if (value) {
    return (
      <div className={cn("flex h-9 items-center gap-2 rounded-[10px] border border-line-strong bg-surface pr-1 pl-3 text-sm", className)}>
        <MapPin className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-ink">{value.name}</span>
        <span className="text-[14px] text-muted">{titleCase(value.place_type)}</span>
        <Button variant="ghost" size="icon-sm" aria-label={`Clear ${value.name}`} onClick={() => onChange(null)}><X /></Button>
      </div>
    );
  }

  const listId = `${id}-results`;
  const showList = open && debounced.length >= 2;
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <Input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Search for a town or locality"
        placeholder="Town or locality"
        className="pl-9"
        value={text}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!showList || !results.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === "Enter") { e.preventDefault(); pick(results[active]); }
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {showList && (
        <ul id={listId} role="listbox"
          className="absolute top-full right-0 left-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-[10px] border border-line bg-surface py-1 shadow-md">
          {q.isFetching && !results.length ? (
            <li className="flex items-center gap-2 px-3 py-2 text-[15px] text-muted"><Spinner />Searching</li>
          ) : q.isError ? (
            <li className="px-3 py-2 text-[15px] text-danger">Search failed. Try again.</li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2 text-[15px] text-muted">No places match “{debounced}”.</li>
          ) : (
            results.map((p, i) => (
              <li key={`${p.name}-${p.latitude}-${p.longitude}`} role="option" aria-selected={i === active}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}
                  className={cn("flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-[15.5px]", i === active ? "bg-sunken" : "hover:bg-surface-2")}>
                  <MapPin className="size-3.5 text-muted" />
                  <span className="flex-1 text-ink">{p.name}</span>
                  <span className="text-[14px] text-muted">{titleCase(p.place_type)}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
