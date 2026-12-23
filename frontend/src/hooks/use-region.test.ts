import { describe, expect, it } from "vitest";

import { matchRegions } from "@/components/shell/region-picker";
import type { Region } from "@/lib/types";

import { pickRegion } from "./use-region";

const r = (id: number, slug: string, name: string) => ({ id, slug, name }) as Region;
const all = [r(1, "tamil-nadu", "Tamil Nadu"), r(2, "madurai", "Madurai district"), r(3, "the-nilgiris", "The Nilgiris district")];

describe("study area", () => {
  it("defaults to the whole state, and falls back to it when a saved area no longer exists", () => {
    expect(pickRegion(all, null)?.slug).toBe("tamil-nadu");
    expect(pickRegion(all, "madurai")?.id).toBe(2);
    expect(pickRegion(all, "gone")?.slug).toBe("tamil-nadu");
    expect(pickRegion(undefined, "madurai")).toBeUndefined();
  });

  it("finds districts by any part of the name, ignoring case and spaces", () => {
    expect(matchRegions(all, "NILG").map((x) => x.id)).toEqual([3]);
    expect(matchRegions(all, "madu rai").map((x) => x.id)).toEqual([2]);
    expect(matchRegions(all, "")).toHaveLength(3);
    expect(matchRegions(all, "kochi")).toEqual([]);
  });
});
