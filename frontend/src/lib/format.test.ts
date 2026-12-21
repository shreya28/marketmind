import { describe, expect, it } from "vitest";

import { inr, inrCompact, metres, num, pct, titleCase } from "./format";

describe("Indian number formatting", () => {
  it("groups rupees in lakh/crore style", () => {
    expect(inr(1234567)).toBe("₹12,34,567");
    expect(inr(-2500)).toBe("−₹2,500");
    expect(inr(null)).toBe("—");
  });

  it("compacts to lakh and crore", () => {
    expect(inrCompact(85000)).toBe("₹85,000");
    expect(inrCompact(150000)).toBe("₹1.5 L");
    expect(inrCompact(2500000)).toBe("₹25 L");
    expect(inrCompact(12300000)).toBe("₹1.23 Cr");
  });

  it("formats counts, percentages and distances", () => {
    expect(num(100000)).toBe("1,00,000");
    expect(pct(12.345)).toBe("12.3%");
    expect(metres(750)).toBe("750 m");
    expect(metres(1500)).toBe("1.5 km");
    expect(titleCase("needs_review")).toBe("Needs review");
  });
});
