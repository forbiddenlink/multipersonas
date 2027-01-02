import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { GradeComparisonBlock } from "@/components/grade-comparison";
import type { GradeComparison } from "@/lib/grade-compare";

afterEach(cleanup);

const base: GradeComparison = {
  before: { grade: "C", score: 78 },
  after: { grade: "B", score: 90 },
  gone: [{ id: "label", help: "Form elements must have labels", impact: "critical", before: 2, after: 0 }],
  goneVerified: true,
  added: [],
  addedVerified: true,
  open: [{ id: "color-contrast", help: "Contrast", impact: "serious", before: 9, after: 4 }],
  unclear: [],
  pagesNotRechecked: 0,
};

describe("GradeComparisonBlock", () => {
  it("counts fixed, new and still open, and links the earlier grade", () => {
    render(<GradeComparisonBlock comparison={base} previousToken="abc" />);
    expect(screen.getByText("Fixed")).toBeInTheDocument();
    expect(screen.getByText("9 to 4 elements")).toBeInTheDocument();
    expect(screen.queryByText("New")).toBeNull();
    expect(screen.getByRole("link", { name: "See the earlier grade" })).toHaveAttribute("href", "/grade/abc");
  });

  it("lists a rule the later grade could not decide as a manual check", () => {
    const unclear = [{ id: "color-contrast", help: "Contrast check", impact: "serious" as const, before: 3, after: 0 }];
    render(<GradeComparisonBlock comparison={{ ...base, gone: [], open: [], unclear }} previousToken="abc" />);
    expect(screen.getByText("Needs a manual check")).toBeInTheDocument();
    expect(screen.getByText("Contrast check")).toBeInTheDocument();
  });

  it("never says fixed when an earlier page was not scanned again", () => {
    render(
      <GradeComparisonBlock comparison={{ ...base, goneVerified: false, pagesNotRechecked: 2 }} previousToken="abc" />,
    );
    expect(screen.queryByText("Fixed")).toBeNull();
    expect(screen.queryByText("fixed")).toBeNull();
    expect(screen.getByText(/2 pages from the earlier grade were not reached/)).toBeInTheDocument();
  });
});
