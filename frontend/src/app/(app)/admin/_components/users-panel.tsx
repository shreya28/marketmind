"use client";

import { useQuery } from "@tanstack/react-query";
import { Pencil, UserPlus, Users } from "lucide-react";
import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { type Column, DataTable } from "@/components/ui/data-table";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useMe } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import type { Role, User } from "@/lib/types";

import { CreateUserDialog, EditUserDialog } from "./user-dialogs";

const ROLE_LABEL: Record<Role, string> = { admin: "Administrator", analyst: "Analyst", viewer: "Viewer" };
const ROLE_TONE: Record<Role, "primary" | "sage" | "neutral"> = { admin: "primary", analyst: "sage", viewer: "neutral" };

export function UsersPanel() {
  const me = useMe();
  const [creating, setCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<User | null>(null);
  const q = useQuery({ queryKey: ["admin-users"], queryFn: () => api.get<User[]>("/admin/users") });

  const columns: Column<User>[] = [
    {
      id: "name", header: "Name",
      cell: (u) => (
        <span className="font-medium text-ink">
          {u.full_name}{u.id === me.data?.id && <span className="ml-1.5 text-[14px] font-normal text-muted">(you)</span>}
        </span>
      ),
    },
    { id: "email", header: "Email", cell: (u) => <span className="text-ink-2">{u.email}</span> },
    { id: "role", header: "Role", cell: (u) => <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABEL[u.role] ?? u.role}</Badge> },
    { id: "active", header: "Status", cell: (u) => u.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="outline">Deactivated</Badge> },
    { id: "login", header: "Last sign-in", cell: (u) => <span className="text-ink-2">{u.last_login_at ? relative(u.last_login_at) : "Never"}</span> },
    {
      id: "edit", header: <span className="sr-only">Actions</span>, align: "right",
      cell: (u) => (
        <Button variant="ghost" size="sm" onClick={() => setEditing(u)} aria-label={`Edit ${u.full_name}`}><Pencil />Edit</Button>
      ),
    },
  ];

  return (
    <Card>
      <CardHeader title="Users" icon={<Users />} description="Everyone who can sign in, and what they are allowed to do."
        action={<Button size="sm" onClick={() => setCreating(true)}><UserPlus />Add user</Button>} />
      {q.isError ? (
        <div className="px-5 pb-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>
      ) : (
        <DataTable rows={q.data ?? []} columns={columns} getRowId={(u) => u.id} loading={q.isLoading} caption="Users"
          rowClassName={(u) => (u.is_active ? undefined : "opacity-70")}
          empty={<EmptyState title="No users">Add the first user with the button above.</EmptyState>} />
      )}
      <CreateUserDialog open={creating} onOpenChange={setCreating} />
      {editing && (
        <EditUserDialog key={editing.id} user={editing} isSelf={editing.id === me.data?.id} onClose={() => setEditing(null)} />
      )}
    </Card>
  );
}
