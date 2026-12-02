import { describe, expect, it, vi } from "vitest";
import { buildReport } from "@/lib/report";

describe("buildReport", () => {
  it("returns null for a malformed id without querying, so the page 404s instead of 500ing", async () => {
    const from = vi.fn();
    await expect(buildReport({ from } as never, "zzz")).resolves.toBeNull();
    expect(from).not.toHaveBeenCalled();
  });
});
