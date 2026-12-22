"use client";

import { createColumnHelper, type RowData, tableFeatures, useTable } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";

import { num } from "@/lib/format";
import { cn } from "@/lib/utils";

import { Button } from "./button";
import { Skeleton } from "./misc";

export interface Column<T> {
  id: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  /** Server-side sort key; omit for unsortable columns. */
  sortKey?: string;
  align?: "left" | "right" | "center";
  className?: string;
  width?: string;
}

const features = tableFeatures({});

/**
 * Headless TanStack Table (v9) with our own markup. Sorting and paging are server-side:
 * the table renders the page it is given and reports header clicks.
 */
export function DataTable<T extends RowData>({
  rows, columns, getRowId, loading, empty, sort, onSort, onRowClick, caption, dense, page, pageSize, total, onPage,
  rowClassName,
}: {
  rows: T[];
  columns: Column<T>[];
  getRowId: (row: T) => string | number;
  loading?: boolean;
  empty?: React.ReactNode;
  sort?: string;
  onSort?: (sort: string) => void;
  onRowClick?: (row: T) => void;
  caption?: string;
  dense?: boolean;
  page?: number;
  pageSize?: number;
  total?: number;
  onPage?: (page: number) => void;
  rowClassName?: (row: T) => string | undefined;
}) {
  const tanstackColumns = React.useMemo(() => {
    const helper = createColumnHelper<typeof features, T>();
    return columns.map((c) => helper.display({ id: c.id, header: () => c.header, cell: (ctx) => c.cell(ctx.row.original) }));
  }, [columns]);
  const table = useTable({ features, columns: tanstackColumns, data: rows, getRowId: (r: T) => String(getRowId(r)) });
  const byId = React.useMemo(() => Object.fromEntries(columns.map((c) => [c.id, c])), [columns]);
  const pad = dense ? "px-3 py-2" : "px-4 py-3";

  function sortIcon(key: string) {
    if (!sort || sort.replace(/^-/, "") !== key) return <ArrowUpDown className="size-3 opacity-40" />;
    return sort.startsWith("-") ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />;
  }

  const pages = total !== undefined && pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;

  return (
    <div>
      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse text-left text-[15.5px]">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id} className="border-b border-line">
                {group.headers.map((header) => {
                  const col = byId[header.column.id];
                  const sortable = col?.sortKey && onSort;
                  const active = sortable && sort?.replace(/^-/, "") === col.sortKey;
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      style={col?.width ? { width: col.width } : undefined}
                      aria-sort={active ? (sort!.startsWith("-") ? "descending" : "ascending") : undefined}
                      className={cn(
                        "whitespace-nowrap bg-surface-2 text-[14px] font-medium text-muted",
                        pad,
                        col?.align === "right" && "text-right",
                        col?.align === "center" && "text-center",
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          className="inline-flex cursor-pointer items-center gap-1 hover:text-ink"
                          onClick={() => onSort!(active && !sort!.startsWith("-") ? `-${col.sortKey}` : col.sortKey!)}
                        >
                          <table.FlexRender header={header} />
                          {sortIcon(col.sortKey!)}
                        </button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    {columns.map((c) => (
                      <td key={c.id} className={pad}><Skeleton className="h-4 w-full max-w-40" /></td>
                    ))}
                  </tr>
                ))
              : table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    className={cn(
                      "border-b border-line last:border-0 transition-colors",
                      onRowClick && "cursor-pointer hover:bg-surface-2",
                      rowClassName?.(row.original),
                    )}
                  >
                    {row.getAllCells().map((cell) => {
                      const col = byId[cell.column.id];
                      return (
                        <td
                          key={cell.id}
                          className={cn(
                            "align-middle text-ink",
                            pad,
                            col?.align === "right" && "text-right tabular",
                            col?.align === "center" && "text-center",
                            col?.className,
                          )}
                        >
                          <table.FlexRender cell={cell} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {!loading && rows.length === 0 && <div className="px-4 py-10">{empty}</div>}
      {onPage && total !== undefined && pageSize && total > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-[15px] text-muted">
          <span className="tabular">
            {num((page! - 1) * pageSize + 1)}–{num(Math.min(page! * pageSize, total))} of {num(total)}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Previous page" disabled={page! <= 1} onClick={() => onPage(page! - 1)}>
              <ChevronLeft />
            </Button>
            <span className="tabular px-1">Page {page} of {pages}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Next page" disabled={page! >= pages} onClick={() => onPage(page! + 1)}>
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
