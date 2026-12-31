import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { GradeEmailCapture } from "@/components/grade-email-field";
import { rememberGradeEmailRequest } from "@/lib/grade-tokens";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("GradeEmailCapture when another request already exists", () => {
  it("does not tell this visitor their address was saved", () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ enabled: true }) })));
    rememberGradeEmailRequest("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "exists");
    render(<GradeEmailCapture token="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" />);
    expect(screen.queryByText(/Email request saved/)).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("already has an email request");
  });
});
