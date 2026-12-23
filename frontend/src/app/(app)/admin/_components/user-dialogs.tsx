"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/form";
import { Switch } from "@/components/ui/misc";
import { Notice } from "@/components/ui/states";
import { ApiError, api, errorMessage, fieldErrors } from "@/lib/api";
import type { Role, User } from "@/lib/types";

export const ROLE_HELP: Record<Role, string> = {
  viewer: "Can read everything and export reports. Cannot change data.",
  analyst: "Can also add and edit records, run pipelines, generate reports and start agent runs.",
  admin: "Can also manage users, read the audit log, run database maintenance and approve changes.",
};

const MIN_PASSWORD = 12;
const PASSWORD_HINT = `At least ${MIN_PASSWORD} characters. A short phrase of unrelated words is easier to remember than symbols. Share it privately; the person should change it after first sign-in.`;

function RoleSelect({ value, onChange, disabled }: { value: Role; onChange: (r: Role) => void; disabled?: boolean }) {
  return (
    <NativeSelect value={value} onChange={(e) => onChange(e.target.value as Role)} disabled={disabled}>
      <option value="viewer">Viewer</option>
      <option value="analyst">Analyst</option>
      <option value="admin">Administrator</option>
    </NativeSelect>
  );
}

export function CreateUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<Role>("viewer");
  const [password, setPassword] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  function reset() { setName(""); setEmail(""); setRole("viewer"); setPassword(""); setErrors({}); }

  const create = useMutation({
    mutationFn: () => api.post<User>("/admin/users", { full_name: name.trim(), email: email.trim(), role, password }),
    onSuccess: (u) => {
      toast.success(`Created ${u.email}`);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      qc.invalidateQueries({ queryKey: ["audit-logs"] });
      reset();
      onOpenChange(false);
    },
    onError: (err) => {
      const fe = fieldErrors(err);
      if (err instanceof ApiError && err.status === 409) fe.email = err.message;
      setErrors(fe);
      if (!Object.keys(fe).length) toast.error(`Couldn't create the user: ${errorMessage(err)}`);
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (name.trim().length < 2) fe.full_name = "Enter the person's full name.";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.trim())) fe.email = "Enter a valid email address.";
    if (password.length < MIN_PASSWORD) fe.password = `Use at least ${MIN_PASSWORD} characters (currently ${password.length}).`;
    setErrors(fe);
    if (!Object.keys(fe).length) create.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }} title="Add a user"
      description="The person signs in with this email and the initial password you set."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="create-user" loading={create.isPending}>Create user</Button>
        </>
      }>
      <form id="create-user" className="space-y-4" onSubmit={submit} noValidate>
        <Field label="Full name" htmlFor="u-name" required error={errors.full_name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
        </Field>
        <Field label="Email" htmlFor="u-email" required error={errors.email}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
        </Field>
        <Field label="Role" htmlFor="u-role" hint={ROLE_HELP[role]} error={errors.role}>
          <RoleSelect value={role} onChange={setRole} />
        </Field>
        <Field label="Initial password" htmlFor="u-password" required error={errors.password} hint={PASSWORD_HINT}>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={200} />
        </Field>
      </form>
    </Dialog>
  );
}

/** Edit role, active status or reset the password. Consequential changes are confirmed in a second step. */
export function EditUserDialog({ user, isSelf, onClose }: { user: User | null; isSelf: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [role, setRole] = React.useState<Role>(user?.role ?? "viewer");
  const [active, setActive] = React.useState(user?.is_active ?? true);
  const [password, setPassword] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>();

  const update = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      if (role !== user!.role) body.role = role;
      if (active !== user!.is_active) body.is_active = active;
      if (password) body.password = password;
      return api.patch<User>(`/admin/users/${user!.id}`, body);
    },
    onSuccess: (u) => {
      toast.success(`Updated ${u.email}`);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      qc.invalidateQueries({ queryKey: ["audit-logs"] });
      setConfirming(false);
      onClose();
    },
    onError: (err) => {
      setConfirming(false);
      const fe = fieldErrors(err);
      if (fe.password) setError(fe.password);
      else toast.error(`Couldn't update the user: ${errorMessage(err)}`);
    },
  });

  if (!user) return null;
  const roleChanged = role !== user.role;
  const deactivating = user.is_active && !active;
  const reactivating = !user.is_active && active;
  const changed = roleChanged || active !== user.is_active || !!password;

  function review(e: React.FormEvent) {
    e.preventDefault();
    if (password && password.length < MIN_PASSWORD) { setError(`Use at least ${MIN_PASSWORD} characters (currently ${password.length}).`); return; }
    setError(undefined);
    setConfirming(true);
  }

  const effects: string[] = [];
  if (roleChanged) effects.push(`Change role from ${user.role} to ${role}. ${ROLE_HELP[role]}`);
  if (deactivating) effects.push("Deactivate the account. They can no longer sign in. Their records and audit history are kept.");
  if (reactivating) effects.push("Reactivate the account so they can sign in again.");
  if (password) effects.push("Replace their password with the new one you entered.");
  const signsOut = roleChanged || deactivating || !!password;

  return (
    <>
      <Dialog open={!confirming} onOpenChange={(o) => !o && onClose()} title={`Edit ${user.full_name}`} description={user.email}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" form="edit-user" disabled={!changed}>Review changes</Button>
          </>
        }>
        <form id="edit-user" className="space-y-4" onSubmit={review} noValidate>
          {isSelf && <Notice>You cannot change your own role or deactivate yourself. Ask another administrator.</Notice>}
          {user.is_demo && <Notice>This is the shared demo account. It is always view only and has no password. You can switch it on or off here.</Notice>}
          <Field label="Role" htmlFor="e-role" hint={ROLE_HELP[role]}>
            <RoleSelect value={role} onChange={setRole} disabled={isSelf || user.is_demo} />
          </Field>
          <label className="flex items-center gap-2.5 text-[15.5px] text-ink-2">
            <Switch checked={active} onCheckedChange={setActive} disabled={isSelf} aria-label="Account active" />
            Account active
          </label>
          {!user.is_demo && (
            <Field label="Reset password" htmlFor="e-password" error={error} hint={`Optional. ${PASSWORD_HINT}`}>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={200} />
            </Field>
          )}
        </form>
      </Dialog>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(o) => !o && setConfirming(false)}
        title={deactivating ? `Deactivate ${user.full_name}?` : "Apply these changes?"}
        tone={deactivating ? "danger" : "primary"}
        confirmLabel={deactivating ? "Deactivate user" : "Save changes"}
        loading={update.isPending}
        onConfirm={() => update.mutate()}
        description={
          <div className="space-y-2">
            <ul className="list-disc space-y-1 pl-5">{effects.map((e) => <li key={e}>{e}</li>)}</ul>
            {signsOut && <p>{user.full_name} is signed out of every session and must sign in again.</p>}
            <p className="text-[14.5px] text-muted">The change is recorded in the audit log.</p>
          </div>
        }
      />
    </>
  );
}
