import {
  Bot, Building2, Cog, Database, FileText, Gauge, Globe2, LineChart, type LucideIcon, MessagesSquare, Scale,
  ShieldCheck, Swords, Telescope,
} from "lucide-react";

import type { Role } from "@/lib/types";

export interface NavItem { href: string; label: string; icon: LucideIcon; role?: Role }
export interface NavGroup { label: string | null; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: null, items: [{ href: "/", label: "Overview", icon: Gauge }] },
  {
    label: "Explore",
    items: [
      { href: "/directory", label: "Business Directory", icon: Building2 },
      { href: "/geo", label: "Geographic Intelligence", icon: Globe2 },
    ],
  },
  {
    label: "Analyse",
    items: [
      { href: "/research", label: "Market Research", icon: Telescope },
      { href: "/competitors", label: "Competitor Intelligence", icon: Swords },
      { href: "/feasibility", label: "Feasibility Analysis", icon: Scale },
      { href: "/predictive", label: "Predictive Analytics", icon: LineChart },
    ],
  },
  {
    label: "AI",
    items: [
      { href: "/assistant", label: "AI Research Assistant", icon: MessagesSquare },
      { href: "/agents", label: "Agent Workspace", icon: Bot },
    ],
  },
  {
    label: "Operate",
    items: [
      { href: "/pipelines", label: "Data Pipelines", icon: Database },
      { href: "/reports", label: "Report Studio", icon: FileText },
    ],
  },
  {
    label: "Manage",
    items: [
      { href: "/admin", label: "Administration", icon: ShieldCheck, role: "admin" },
      { href: "/settings", label: "Settings", icon: Cog },
    ],
  },
];
