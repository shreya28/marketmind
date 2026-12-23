"use client";

import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { ChevronsLeft, Compass, LogOut, Map, Menu, Moon, Sun, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Skeleton, Tooltip } from "@/components/ui/misc";
import { ErrorState } from "@/components/ui/states";
import { isSignedOut, useCan, useLogout, useMe } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Scout } from "@/components/scout/scout";
import { setPrefs as setScoutPrefs, useScoutPrefs } from "@/components/scout/prefs";
import { requestTour } from "@/components/scout/bus";

import { Logo } from "./logo";
import { NAV } from "./nav";
import { RegionPicker } from "./region-picker";

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const can = useCan();
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4">
      {NAV.map((group, gi) => {
        const items = group.items.filter((i) => !i.role || can(i.role));
        if (!items.length) return null;
        return (
          <div key={gi} className={cn(gi > 0 && "mt-5")}>
            {group.label && !collapsed && <p className="mb-1.5 px-2.5 text-[13.5px] font-medium text-muted/90">{group.label}</p>}
            {group.label && collapsed && <div className="mx-2.5 mb-2 border-t border-line" />}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active = isActive(pathname, item.href);
                const link = (
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex h-9 items-center gap-2.5 rounded-[9px] px-2.5 text-[15.5px] transition-colors",
                      active ? "bg-surface font-medium text-ink shadow-sm ring-1 ring-line" : "text-ink-2 hover:bg-surface/70 hover:text-ink",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    <item.icon className={cn("size-[17px] shrink-0", active ? "text-primary" : "text-muted group-hover:text-ink-2")} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
                return <li key={item.href}>{collapsed ? <Tooltip content={item.label} side="right">{link}</Tooltip> : link}</li>;
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function UserMenu() {
  const { data: me } = useMe();
  const logout = useLogout();
  const { resolvedTheme, setTheme } = useTheme();
  const scout = useScoutPrefs();
  if (!me) return <Skeleton className="size-8 rounded-full" />;
  const initials = me.full_name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <button className="flex cursor-pointer items-center gap-2 rounded-full py-0.5 pr-2 pl-0.5 hover:bg-sunken" aria-label="Account menu">
          <span className="grid size-8 place-items-center rounded-full bg-ink text-[14px] font-semibold text-bg">{initials}</span>
          <span className="hidden text-left leading-tight md:block">
            <span className="block text-[15px] font-medium text-ink">{me.full_name}</span>
            <span className="block text-[13.5px] capitalize text-muted">{me.is_demo ? "View only" : me.role}</span>
          </span>
        </button>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} className="z-50 w-60 rounded-[12px] border border-line bg-surface p-1.5 shadow-lg">
          <div className="px-2.5 py-2">
            <p className="text-[15px] font-medium text-ink">{me.full_name}</p>
            <p className="truncate text-[14px] text-muted">{me.is_demo ? "Shared demo, view only" : me.email}</p>
          </div>
          <Dropdown.Separator className="my-1 h-px bg-line" />
          <Dropdown.Item asChild>
            <Link href="/settings" className="flex cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2 text-[15px] text-ink-2 outline-none data-[highlighted]:bg-sunken">
              <UserRound className="size-4" />Settings
            </Link>
          </Dropdown.Item>
          <Dropdown.Item
            onSelect={() => requestTour("all")}
            className="flex cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2 text-[15px] text-ink-2 outline-none data-[highlighted]:bg-sunken"
          >
            <Map className="size-4" />Take a tour
          </Dropdown.Item>
          <Dropdown.Item
            onSelect={() => setScoutPrefs({ hidden: !scout.hidden })}
            className="flex cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2 text-[15px] text-ink-2 outline-none data-[highlighted]:bg-sunken"
          >
            <Compass className="size-4" />
            {scout.hidden ? "Show Scout, the guide" : "Hide Scout, the guide"}
          </Dropdown.Item>
          <Dropdown.Item
            onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            className="flex cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2 text-[15px] text-ink-2 outline-none data-[highlighted]:bg-sunken"
          >
            {resolvedTheme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
          </Dropdown.Item>
          <Dropdown.Separator className="my-1 h-px bg-line" />
          <Dropdown.Item onSelect={logout} className="flex cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2 text-[15px] text-danger outline-none data-[highlighted]:bg-danger-soft">
            <LogOut className="size-4" />Sign out
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { data: me, error, refetch } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(
    () => typeof window !== "undefined" && localStorage.getItem("mm-sidebar") === "collapsed",
  );
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const { resolvedTheme, setTheme } = useTheme();

  React.useEffect(() => {
    // Keep the query string so deep links (?id=, map points) survive signing in.
    if (isSignedOut(error)) router.replace(`/login?next=${encodeURIComponent(pathname + window.location.search)}`);
  }, [error, router, pathname]);

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem("mm-sidebar", c ? "open" : "collapsed");
      return !c;
    });
  };

  if (!me && error && !isSignedOut(error)) {
    return (
      <div className="grid min-h-screen place-items-center p-6">
        <ErrorState error={error} onRetry={() => refetch()} />
      </div>
    );
  }
  if (!me) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Logo className="size-10 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only z-50 rounded bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      {/* Desktop sidebar */}
      <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-sunken/60 transition-[width] duration-200 lg:flex", collapsed ? "w-[68px]" : "w-[252px]")}>
        <div className={cn("flex h-16 items-center gap-2.5 px-4", collapsed && "justify-center px-0")}>
          <Logo className="size-8 shrink-0" />
          {!collapsed && (
            <div className="leading-tight">
              <p className="font-display text-[17px] text-ink">MarketMind</p>
              <p className="text-[13.5px] text-muted">Intelligence</p>
            </div>
          )}
        </div>
        <Sidebar collapsed={collapsed} />
        <div className={cn("border-t border-line p-3", collapsed && "flex justify-center")}>
          <Button variant="ghost" size="sm" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className={cn(!collapsed && "w-full justify-start")}>
            <ChevronsLeft className={cn("transition-transform", collapsed && "rotate-180")} />
            {!collapsed && "Collapse"}
          </Button>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-[#0b1322]/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[272px] flex-col bg-bg shadow-lg">
            <div className="flex h-16 items-center justify-between px-4">
              <div className="flex items-center gap-2.5"><Logo className="size-8" /><p className="font-display text-[17px]">MarketMind</p></div>
              <Button variant="ghost" size="icon-sm" aria-label="Close menu" onClick={() => setMobileOpen(false)}><X /></Button>
            </div>
            <Sidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-bg/85 px-4 backdrop-blur-md md:px-6">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}><Menu /></Button>
          <div className="flex min-w-0 items-center gap-2 text-[15px]">
            <span className="hidden text-muted sm:inline">Study area</span>
            <RegionPicker />
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <Tooltip content="Scout walks you through every page and explains each panel">
              <Button variant="ghost" size="sm" data-testid="take-tour" onClick={() => requestTour("all")} aria-label="Take a tour">
                <Compass /><span className="hidden sm:inline">Take a tour</span>
              </Button>
            </Tooltip>
            <Tooltip content={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
              <Button variant="ghost" size="icon-sm" aria-label="Toggle colour theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
                {resolvedTheme === "dark" ? <Sun /> : <Moon />}
              </Button>
            </Tooltip>
            <UserMenu />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
      <Scout />
    </div>
  );
}
