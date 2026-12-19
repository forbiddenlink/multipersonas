import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// The worker image ships Chromium for one exact Playwright release. If the
// `playwright` package the engine loads is a different version, it looks for a
// browser build the image does not have and every scan fails with "Chromium is
// not installed". A dependency bump on 2026-12-01 (#288) moved the package to
// 1.65.1 while the image stayed on v1.64.1, and every hosted grade failed for
// 18 days. This keeps the two locked together.

const dockerfile = readFileSync(new URL("../../worker/Dockerfile", import.meta.url), "utf8");
const lockfile = readFileSync(new URL("../../pnpm-lock.yaml", import.meta.url), "utf8");

describe("worker Playwright image", () => {
  it("uses the same Playwright version as the lockfile", () => {
    const imageTag = dockerfile.match(/mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)-/)?.[1];
    const resolved = [...lockfile.matchAll(/^ {2}playwright@(\d+\.\d+\.\d+):/gm)].map((m) => m[1]);

    expect(imageTag, "worker/Dockerfile has no mcr.microsoft.com/playwright:vX.Y.Z tag").toBeDefined();
    expect(resolved.length, "pnpm-lock.yaml resolves no playwright package").toBeGreaterThan(0);
    expect(new Set(resolved), "pnpm-lock.yaml resolves more than one playwright version").toEqual(new Set([resolved[0]]));
    expect(imageTag).toBe(resolved[0]);
  });
});
