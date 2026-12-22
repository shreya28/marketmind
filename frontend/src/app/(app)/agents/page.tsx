"use client";

import { Bot, Workflow } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { EmptyState } from "@/components/ui/states";

import { AgentCatalog } from "./_components/agent-catalog";
import { Composer } from "./_components/composer";
import { RunDetail } from "./_components/run-detail";
import { RunsList, useRuns } from "./_components/runs-list";

export default function AgentWorkspacePage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-96" />}>
      <AgentWorkspace />
    </React.Suspense>
  );
}

function AgentWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // The selected run lives in the URL (?id=), so a run can be linked to and survives a reload.
  const raw = Number(params.get("id"));
  const picked = Number.isInteger(raw) && raw > 0 ? raw : null;
  const setPicked = (id: number | null) =>
    router.replace(id ? `${pathname}?id=${id}` : pathname, { scroll: false });
  const runs = useRuns();
  // Until the user picks a run, show the most recent one.
  const selectedId = picked ?? runs.data?.[0]?.id ?? null;

  return (
    <>
      <PageHeader
        title="Agent workspace"
        description="Ask a business question in plain words. A supervisor agent plans the work, specialist agents call validated tools, and every step is logged so you can check how the answer was reached."
      />

      <Tabs defaultValue="workspace">
        <TabsList className="mb-5">
          <TabsTrigger value="workspace"><Workflow />Workspace</TabsTrigger>
          <TabsTrigger value="catalogue"><Bot />Agent catalogue</TabsTrigger>
        </TabsList>

        <TabsContent value="workspace">
          <div className="grid items-start gap-4 xl:grid-cols-[400px_1fr]">
            <div className="space-y-4">
              <div data-scout-panel="agents.composer"><Composer onStarted={setPicked} /></div>
              <div data-scout-panel="agents.runs"><RunsList selectedId={selectedId} onSelect={setPicked} /></div>
            </div>
            <div className="min-w-0">
              {selectedId !== null ? (
                <RunDetail key={selectedId} runId={selectedId} />
              ) : (
                <Card className="px-5 py-16">
                  <EmptyState icon={Workflow} title="No run selected">
                    Start an analysis or pick one from the list to see its plan, each step the agents took and the findings.
                  </EmptyState>
                </Card>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="catalogue">
          <AgentCatalog />
        </TabsContent>
      </Tabs>
    </>
  );
}
