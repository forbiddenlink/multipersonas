import { describe, expect, it, vi } from "vitest";
import { getProject } from "@/lib/projects";

function client(result: { data: unknown; error: { code: string; message: string } | null }) {
  const single = vi.fn(async () => result);
  const eq = vi.fn(() => ({ single }));
  const select = vi.fn(() => ({ eq }));
  return { supabase: { from: vi.fn(() => ({ select })) }, single };
}

describe("getProject", () => {
  it("returns null for a malformed id without querying", async () => {
    const { supabase, single } = client({ data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } });
    await expect(getProject(supabase as never, "zzz")).resolves.toBeNull();
    expect(single).not.toHaveBeenCalled();
  });

  it("returns null when the database rejects the uuid cast", async () => {
    const { supabase } = client({ data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } });
    await expect(getProject(supabase as never, "00000000-0000-0000-0000-000000000000")).resolves.toBeNull();
  });

  it("returns null when no row is visible (missing or owned by someone else)", async () => {
    const { supabase } = client({ data: null, error: { code: "PGRST116", message: "no rows" } });
    await expect(getProject(supabase as never, "00000000-0000-0000-0000-000000000000")).resolves.toBeNull();
  });

  it("still throws on other read failures", async () => {
    const { supabase } = client({ data: null, error: { code: "XX000", message: "boom" } });
    await expect(getProject(supabase as never, "00000000-0000-0000-0000-000000000000")).rejects.toThrow("Could not load project");
  });
});
