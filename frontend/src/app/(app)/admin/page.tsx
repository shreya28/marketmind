"use client";

import { ShieldCheck } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan, useMe } from "@/hooks/use-auth";

import { AuditPanel } from "./_components/audit-panel";
import { UsersPanel } from "./_components/users-panel";

export default function AdminPage() {
  const me = useMe();
  const can = useCan();

  return (
    <>
      <PageHeader title="Administration" description="Manage who can sign in and what they can do, and review the audit trail." />
      {me.isLoading ? (
        <div className="space-y-4"><Skeleton className="h-64 rounded-[14px]" /><Skeleton className="h-96 rounded-[14px]" /></div>
      ) : me.isError ? (
        <ErrorState error={me.error} onRetry={() => me.refetch()} />
      ) : !can("admin") ? (
        <Card className="py-16">
          <EmptyState icon={ShieldCheck} title="You need administrator access">
            User management and the audit log are limited to administrators. Ask an administrator if you need to change someone&apos;s access.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-4">
          <div data-scout-panel="admin.users"><UsersPanel /></div>
          <div data-scout-panel="admin.audit"><AuditPanel /></div>
        </div>
      )}
    </>
  );
}
