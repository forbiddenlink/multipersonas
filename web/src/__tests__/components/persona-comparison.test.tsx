import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PersonaComparisonPanel } from "@/components/persona-comparison";
import { StuckPoints } from "@/components/stuck-points";
import type { PersonaComparison } from "@/lib/persona-comparison";

afterEach(cleanup);

// Marks client-side navigations. The recorder reads ?persona= and ?step= once, when it mounts,
// so a link to another moment of the same run has to load the page again.
vi.mock("next/link", () => ({
  default: (props: React.ComponentProps<"a">) => <a data-client-nav="true" {...props} />,
}));

const comparison: PersonaComparison = {
  personas: [
    { personaId: "a", change: "improved", before: "blocked", after: "reached", beforeStep: 3, afterStep: 1 },
  ],
  notCompared: ["b"],
  clearedPages: ["https://x.test/cart"],
  notRevisitedPages: ["https://x.test/signup"],
  newPages: [],
};
const renderPanel = (over: Partial<PersonaComparison> = {}) =>
  render(
    <PersonaComparisonPanel
      comparison={{ ...comparison, ...over }}
      runId="new-run"
      runDate="2026-12-31T00:00:00Z"
      earlier={{ id: "old-run", created_at: "2026-12-20T00:00:00Z" }}
      nameOf={(id) => `Persona ${id}`}
    />,
  );

describe("PersonaComparisonPanel", () => {
  it("links each outcome to its own run and step", () => {
    renderPanel();
    const hrefs = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(hrefs).toContain("/audits/old-run?persona=a&step=3");
    expect(hrefs).toContain("/audits/new-run?persona=a&step=1");
  });

  it("reloads the page for a moment in this run so the recorder moves to it", () => {
    renderPanel();
    expect(screen.getByRole("link", { name: "Persona a, this run: reached" }).hasAttribute("data-client-nav")).toBe(false);
  });

  it("says a change could be luck and never claims a fix", () => {
    const { container } = renderPanel();
    expect(container.textContent).toMatch(/could be luck/);
    expect(container.textContent).not.toMatch(/fixed|resolved|proves|WCAG|compliant/i);
  });

  it("keeps unvisited pages apart from cleared ones and names personas it left out", () => {
    renderPanel();
    expect(screen.getByText("No longer stuck on")).toBeTruthy();
    expect(screen.getByText("Stuck last time, not visited this time")).toBeTruthy();
    expect(screen.getByText(/Not compared.*Persona b/)).toBeTruthy();
    expect(screen.queryByText("Newly stuck on")).toBeNull();
  });

  it("states that nothing can be compared when no persona has both walks", () => {
    const { container } = renderPanel({ personas: [], clearedPages: [], notRevisitedPages: [] });
    expect(container.textContent).toMatch(/nothing to compare/);
    expect(container.textContent).not.toMatch(/could be luck/);
  });
});

it("links each stuck persona to the step where they got stuck", () => {
  render(
    <StuckPoints
      runId="r1"
      nameOf={(id) => `Persona ${id}`}
      points={[
        {
          pageUrl: "https://x.test/cart",
          personaIds: ["a"],
          blockedPersonaIds: ["a"],
          peakFrustration: 80,
          moments: [{ personaId: "a", stepIndex: 4 }],
        },
      ]}
    />,
  );
  expect(screen.getByRole("link", { name: "Persona a, step 5" }).getAttribute("href")).toBe(
    "/audits/r1?persona=a&step=4",
  );
});

it("reloads the page for a stuck step so the recorder moves to it", () => {
  render(
    <StuckPoints
      runId="r1"
      nameOf={(id) => `Persona ${id}`}
      points={[{ pageUrl: "https://x.test/cart", personaIds: ["a"], blockedPersonaIds: ["a"], peakFrustration: 80, moments: [{ personaId: "a", stepIndex: 4 }] }]}
    />,
  );
  expect(screen.getByRole("link", { name: "Persona a, step 5" }).hasAttribute("data-client-nav")).toBe(false);
});
