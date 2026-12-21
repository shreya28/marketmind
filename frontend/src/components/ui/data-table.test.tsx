import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type Column, DataTable } from "./data-table";

type Row = { id: number; name: string; count: number };
const rows: Row[] = [{ id: 1, name: "Alpha", count: 3 }, { id: 2, name: "Beta", count: 7 }];
const columns: Column<Row>[] = [
  { id: "name", header: "Name", sortKey: "name", cell: (r) => r.name },
  { id: "count", header: "Count", align: "right", cell: (r) => r.count },
];

describe("DataTable", () => {
  it("renders rows and reports sort and row clicks", () => {
    const onSort = vi.fn();
    const onRow = vi.fn();
    render(<DataTable rows={rows} columns={columns} getRowId={(r) => r.id} sort="name" onSort={onSort} onRowClick={onRow} />);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /name/i }));
    expect(onSort).toHaveBeenCalledWith("-name");
    fireEvent.click(screen.getByText("Beta"));
    expect(onRow).toHaveBeenCalledWith(rows[1]);
  });

  it("shows the empty state when there are no rows", () => {
    render(<DataTable rows={[]} columns={columns} getRowId={(r) => r.id} empty={<p>Nothing here</p>} />);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
  });
});
