import { describe, expect, it } from "vitest";
import { isUuid } from "@/lib/uuid";

describe("isUuid", () => {
  it("accepts a canonical uuid in either case", () => {
    expect(isUuid("00000000-0000-0000-0000-000000000000")).toBe(true);
    expect(isUuid("ABCDEF01-2345-6789-abcd-ef0123456789")).toBe(true);
  });
  it("rejects anything else", () => {
    for (const v of ["zzz", "", "0000000000000000000000000000000000000", 42, null, undefined]) {
      expect(isUuid(v)).toBe(false);
    }
  });
});
