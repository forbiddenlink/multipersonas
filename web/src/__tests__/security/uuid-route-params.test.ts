import { readFileSync } from "node:fs";
import path from "node:path";
import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A route segment id that reaches a uuid column unchecked makes Postgres throw 22P02,
// which surfaced as a 500 twice (#297 projects, #299 audit reports). Every file under a
// uuid-keyed dynamic segment must call isUuid, or delegate to a helper that does.
const ROOT = path.join(process.cwd(), "src/app");

// Files that pass the id to a helper which already guards it with isUuid.
const DELEGATES_TO_GUARDED_HELPER = new Set([
  "(app)/audits/[id]/report/page.tsx", // buildReport (lib/report.ts)
  "(app)/projects/[id]/page.tsx", // getProject (lib/projects.ts)
]);

const UUID_SEGMENTS = ["[id]", "[jobId]"];

describe("uuid-keyed dynamic route files", () => {
  const files = globSync("**/*.{ts,tsx}", { cwd: ROOT })
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => UUID_SEGMENTS.some((seg) => f.includes(`/${seg}/`) || f.startsWith(`${seg}/`)))
    .filter((f) => /(^|\/)(page|route|actions|share-actions)\.tsx?$/.test(f));

  it("finds the route files", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it.each(files)("%s guards its id with isUuid", (file) => {
    if (DELEGATES_TO_GUARDED_HELPER.has(file)) return;
    expect(readFileSync(path.join(ROOT, file), "utf8")).toMatch(/\bisUuid\(/);
  });

  it("keeps the delegate allowlist honest", () => {
    for (const file of DELEGATES_TO_GUARDED_HELPER) expect(files).toContain(file);
  });
});
