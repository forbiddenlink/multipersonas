import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RegradeLink } from "@/components/regrade-link";

afterEach(() => {
  cleanup();
  window.history.pushState({}, "", "/");
});

describe("RegradeLink", () => {
  it("keeps the earlier token out of the address and remembers it on click", () => {
    const before = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    window.history.pushState({}, "", "/grade");
    render(
      <RegradeLink entryUrl="https://example.com" fromToken={before}>
        Grade again
      </RegradeLink>,
    );
    const link = screen.getByRole("link", { name: "Grade again" });
    expect(link.getAttribute("href")).toBe("/grade?url=https%3A%2F%2Fexample.com");
    fireEvent.click(link);
    expect(document.cookie).toContain(`pa_regrade_from=${before}`);
  });
});
