import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GradeHistory } from "@/components/grade-history";

afterEach(() => {
  cleanup();
});

describe("GradeHistory", () => {
  it("points an empty dashboard at the free public grade, not hosted behind-login", () => {
    render(<GradeHistory grades={[]} />);
    expect(screen.getByText(/no saved grades yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /run a free grade/i })).toHaveAttribute("href", "/grade");
    expect(screen.getByText(/Behind-login scans stay in the CLI/i)).toBeInTheDocument();
  });

  it("links each saved grade to its public share page", () => {
    render(
      <GradeHistory
        grades={[
          {
            token: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            entry_url: "https://example.com/pricing",
            status: "completed",
            letter: "B",
            created_at: "2026-09-13T00:00:00.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: /view the public grade for example.com/i })).toHaveAttribute(
      "href",
      "/grade/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
    expect(screen.getByText("B")).toBeInTheDocument();
  });

  it("shows how a page's grade moved and offers a re-grade once per page", () => {
    const grade = (token: string, entry_url: string, letter: string | null, status = "completed") => ({
      token,
      entry_url,
      letter,
      status,
      created_at: "2026-09-13T00:00:00.000Z",
    });
    render(
      <GradeHistory
        grades={[
          grade("t4", "https://example.com/", "A"),
          grade("t3", "https://example.com/", null, "failed"),
          grade("t2", "https://example.com/", "C"),
          grade("t1", "https://example.com/pricing", "D"),
        ]}
      />,
    );
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent(/C.*to A/);
    expect(rows[1]).toHaveTextContent("not graded");
    expect(rows[2]).not.toHaveTextContent(/ to /);
    expect(rows[3]).not.toHaveTextContent(/ to /);
    const links = screen.getAllByRole("link", { name: /^Re-grade/ });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/grade?url=https%3A%2F%2Fexample.com%2F",
      "/grade?url=https%3A%2F%2Fexample.com%2Fpricing",
    ]);
  });
});
