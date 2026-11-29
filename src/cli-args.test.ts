import { describe, it, expect } from "vitest";
import { InvalidArgumentError } from "commander";
import { positiveIntOption } from "./cli-args.js";

describe("positiveIntOption", () => {
  const parse = positiveIntOption("--count", 20);

  it("accepts whole numbers in range", () => {
    expect(parse("1")).toBe(1);
    expect(parse(" 12 ")).toBe(12);
    expect(parse("20")).toBe(20);
  });

  it.each(["abc", "", "0", "-3", "2.5", "5x", "21", "1e3", "99999999999999999999"])(
    "rejects %j with a usage error",
    (input) => {
      expect(() => parse(input)).toThrow(InvalidArgumentError);
    },
  );
});
