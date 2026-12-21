import { BadgeCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/misc";
import type { CompetitorProfile } from "@/lib/types";

export interface CompetitorRow extends CompetitorProfile { distance_m?: number }

export interface NearbyResult {
  id: number; name: string; category: string; category_label: string; distance_m: number;
}

export const PRICE_LEVELS: { value: number; symbol: string; label: string }[] = [
  { value: 1, symbol: "₹", label: "Budget" },
  { value: 2, symbol: "₹₹", label: "Mid-range" },
  { value: 3, symbol: "₹₹₹", label: "Premium" },
  { value: 4, symbol: "₹₹₹₹", label: "Top end" },
];

/** Online presence checks recorded by analysts. Unknown keys are left out entirely, never assumed. */
export const PRESENCE_KEYS: { key: string; label: string }[] = [
  { key: "google_business_profile", label: "Google Business Profile" },
  { key: "instagram", label: "Instagram" },
  { key: "facebook", label: "Facebook" },
  { key: "whatsapp_business", label: "WhatsApp Business" },
  { key: "delivery_apps", label: "Delivery or marketplace apps" },
];

export function NotAvailable({ className }: { className?: string }) {
  return <span className={className ?? "text-[13px] text-muted italic"}>Not available</span>;
}

export function PriceLevel({ level, verified }: { level: number | null; verified: boolean }) {
  if (!level) return <NotAvailable />;
  const p = PRICE_LEVELS.find((x) => x.value === level);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="tabular font-medium text-ink">{p?.symbol}</span>
      <span className="text-[12.5px] text-muted">{p?.label}</span>
      {verified ? (
        <Tooltip content="Price level checked against observed prices or a menu.">
          <span><Badge tone="success"><BadgeCheck />Verified</Badge></span>
        </Tooltip>
      ) : (
        <Tooltip content="Analyst judgement, not checked against observed prices.">
          <span><Badge tone="warning">Estimate</Badge></span>
        </Tooltip>
      )}
    </span>
  );
}
