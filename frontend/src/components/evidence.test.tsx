import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EvidenceBadge, VerificationBadge } from "./evidence";

const wrap = (ui: React.ReactNode) => render(<TooltipPrimitive.Provider>{ui}</TooltipPrimitive.Provider>);

describe("provenance labels", () => {
  it("labels each evidence type in plain words", () => {
    wrap(<><EvidenceBadge type="assumption" /><EvidenceBadge type="ai_generated" /><EvidenceBadge type="calculated" /></>);
    expect(screen.getByText("Assumption")).toBeInTheDocument();
    expect(screen.getByText("AI-generated")).toBeInTheDocument();
    expect(screen.getByText("Calculated")).toBeInTheDocument();
  });

  it("falls back to Unverified for unknown evidence", () => {
    wrap(<EvidenceBadge type="something-new" />);
    expect(screen.getByText("Unverified")).toBeInTheDocument();
  });

  it("shows verification status", () => {
    wrap(<VerificationBadge status="needs_review" />);
    expect(screen.getByText("Needs review")).toBeInTheDocument();
  });
});
