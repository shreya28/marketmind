"use client";

import { Activity, ClipboardCheck, Database, Lock } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { EmptyState } from "@/components/ui/states";
import { useCan, useMe } from "@/hooks/use-auth";

import { ApprovalsTab } from "./_components/approvals-tab";
import { HealthTab } from "./_components/health-tab";
import { PipelinesTab } from "./_components/pipelines-tab";

const TABS = ["pipelines", "health", "approvals"] as const;
type Tab = (typeof TABS)[number];

function PipelinesPageInner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const me = useMe();
  const can = useCan();
  const raw = params.get("tab");
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? "") ? (raw as Tab) : "pipelines";

  function setTab(t: string) {
    const next = new URLSearchParams(params.toString());
    if (t === "pipelines") next.delete("tab");
    else next.set("tab", t);
    const s = next.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }

  const analystOnly = (
    <Card className="py-12">
      <EmptyState icon={Lock} title="You need the analyst role for this view">
        Database health and approval requests are visible to analysts and administrators. Ask an administrator if you need access.
      </EmptyState>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Data pipelines"
        description="Where the directory's data comes from, how each import went, the state of the database, and changes waiting for sign-off."
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="Data pipelines sections" className="mb-5">
          <TabsTrigger value="pipelines"><Database />Pipelines</TabsTrigger>
          <TabsTrigger value="health"><Activity />Database health</TabsTrigger>
          <TabsTrigger value="approvals"><ClipboardCheck />Approvals</TabsTrigger>
        </TabsList>
        <TabsContent value="pipelines" data-scout-panel="pipelines.pipelines"><PipelinesTab /></TabsContent>
        <TabsContent value="health">
          {me.isLoading ? <Skeleton className="h-64" /> : can("analyst") ? <HealthTab /> : analystOnly}
        </TabsContent>
        <TabsContent value="approvals">
          {me.isLoading ? <Skeleton className="h-64" /> : can("analyst") ? <ApprovalsTab /> : analystOnly}
        </TabsContent>
      </Tabs>
    </>
  );
}

export default function PipelinesPage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-96" />}>
      <PipelinesPageInner />
    </React.Suspense>
  );
}
