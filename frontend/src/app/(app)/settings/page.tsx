"use client";

import { ExternalLink, Info, Monitor, Moon, Palette, ShieldCheck, Sun, UserRound } from "lucide-react";
import { useTheme } from "next-themes";
import * as React from "react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { ErrorState } from "@/components/ui/states";
import { useMe } from "@/hooks/use-auth";
import { date, relative } from "@/lib/format";
import type { Role } from "@/lib/types";
import { cn } from "@/lib/utils";

import { AiStatusCard } from "./_components/ai-status-card";

const APP_VERSION = "0.1.0";

const ROLE: Record<Role, { label: string; help: string }> = {
  viewer: { label: "Viewer", help: "You can read everything and export reports. Ask an administrator if you need to change data." },
  analyst: { label: "Analyst", help: "You can add and edit records, run pipelines, generate reports and start agent runs." },
  admin: { label: "Administrator", help: "You can also manage users, read the audit log, run database maintenance and approve changes." },
};

const THEMES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Match device", icon: Monitor },
] as const;

const subscribe = () => () => {};

function Appearance() {
  const { theme, setTheme } = useTheme();
  // next-themes only knows the theme in the browser; avoid a hydration mismatch on the selected state.
  const mounted = React.useSyncExternalStore(subscribe, () => true, () => false);
  return (
    <Card>
      <CardHeader title="Appearance" icon={<Palette />} description="Saved in this browser only." />
      <CardBody>
        <div role="radiogroup" aria-label="Colour theme" className="grid grid-cols-3 gap-2 sm:max-w-md">
          {THEMES.map((t) => {
            const active = mounted && theme === t.value;
            const Icon = t.icon;
            return (
              <button key={t.value} type="button" role="radio" aria-checked={active} onClick={() => setTheme(t.value)}
                className={cn(
                  "flex cursor-pointer flex-col items-center gap-1.5 rounded-[12px] border px-3 py-3 text-[13px] transition-colors",
                  active ? "border-primary bg-primary-soft text-ink" : "border-line bg-surface-2 text-ink-2 hover:border-line-strong hover:text-ink",
                )}>
                <Icon className="size-5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}

function Account() {
  const me = useMe();
  const u = me.data;
  return (
    <Card>
      <CardHeader title="Your account" icon={<UserRound />} />
      <CardBody>
        {me.isError ? <ErrorState error={me.error} onRetry={() => me.refetch()} /> : !u ? <Skeleton className="h-32" /> : (
          <>
            <dl className="grid gap-x-6 gap-y-3 text-[13.5px] sm:grid-cols-2">
              <div><dt className="text-[12.5px] text-muted">Name</dt><dd className="text-ink">{u.full_name}</dd></div>
              <div><dt className="text-[12.5px] text-muted">Email</dt><dd className="break-all text-ink">{u.email}</dd></div>
              <div><dt className="text-[12.5px] text-muted">Role</dt><dd><Badge tone="primary">{ROLE[u.role]?.label ?? u.role}</Badge></dd></div>
              <div><dt className="text-[12.5px] text-muted">Last sign-in</dt><dd className="text-ink">{u.last_login_at ? relative(u.last_login_at) : "Not recorded"}</dd></div>
              <div><dt className="text-[12.5px] text-muted">Member since</dt><dd className="text-ink">{date(u.created_at)}</dd></div>
            </dl>
            <p className="mt-4 text-[13px] leading-5 text-muted">
              {ROLE[u.role]?.help} To change your name or password, ask an administrator.
            </p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function Privacy() {
  return (
    <Card>
      <CardHeader title="Data and privacy" icon={<ShieldCheck />} />
      <CardBody>
        <ul className="space-y-3 text-[13.5px] leading-6 text-ink-2">
          <li>
            <span className="font-medium text-ink">Business data. </span>
            Most business records come from OpenStreetMap, © OpenStreetMap contributors, available under the{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">
              Open Database License (ODbL)
            </a>. Reuse must credit OpenStreetMap and share derived databases under the same licence. Coverage in smaller towns is incomplete.
          </li>
          <li>
            <span className="font-medium text-ink">Demo records. </span>
            Records marked Demo are synthetic, created to show how the platform works. They are not real businesses and must not be cited.
          </li>
          <li>
            <span className="font-medium text-ink">Personal data. </span>
            Do not upload documents or CSV files containing personal data (names, phone numbers or addresses of individuals, customer
            lists, employee records) unless there is a lawful basis and a stated purpose under India&apos;s Digital Personal Data Protection
            Act, 2023. Use only the minimum needed, and remove it when the purpose is served.
          </li>
          <li>
            <span className="font-medium text-ink">Audit trail. </span>
            Sign-ins, changes, exports and approvals are recorded with the account that made them.
          </li>
        </ul>
      </CardBody>
    </Card>
  );
}

function About() {
  return (
    <Card>
      <CardHeader title="About" icon={<Info />} />
      <CardBody className="space-y-3 text-[13.5px] text-ink-2">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[160px_1fr]">
          <dt className="text-muted">Application</dt><dd className="text-ink">MarketMind Intelligence</dd>
          <dt className="text-muted">Version</dt><dd className="tabular text-ink">{APP_VERSION}</dd>
        </dl>
        <a href="/api/docs" target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-primary hover:underline">
          API reference<ExternalLink className="size-3.5" aria-hidden />
        </a>
        <p className="text-[12.5px] text-muted">Interactive documentation of every endpoint. Calls made from it use your current session and role.</p>
      </CardBody>
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your account, how the app looks, and how the platform is configured." />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Account />
          <Appearance />
          <About />
        </div>
        <div className="space-y-4">
          <div data-scout-panel="settings.ai-status"><AiStatusCard /></div>
          <Privacy />
        </div>
      </div>
    </>
  );
}
