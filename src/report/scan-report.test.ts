import { describe, it, expect } from "vitest";
import { generateScanReport } from "./generator.js";

const s = (key: string, expires: string) => ({ key, reason: "vendor widget", owner: "ana", expires });

describe("generateScanReport suppressions", () => {
  it("lists expired, suppressed and unmatched suppressions in separate sections", () => {
    const md = generateScanReport("https://x/", [], ["https://x/"], [], {
      active: [s("a|1", "2099-01-01")], expired: [s("b|2", "2020-01-01")], unmatched: [s("c|3", "2099-01-01")],
    });
    expect(md).toMatch(/## Expired suppressions\n[\s\S]*`b\|2`: vendor widget \(owner ana, expires 2020-01-01\)/);
    expect(md).toMatch(/## Suppressed defects \(accepted risk\)\n[\s\S]*`a\|1`/);
    expect(md).toMatch(/## Suppressions matching no current defect\n[\s\S]*`c\|3`/);
  });

  it("adds no suppression sections when none were supplied", () => {
    expect(generateScanReport("https://x/", [], ["https://x/"])).not.toMatch(/uppress/);
  });
});

describe("generateScanReport broken links", () => {
  it("lists dead same-site links apart from the defect count", () => {
    const md = generateScanReport("https://x/", [], ["https://x/"], [], undefined, [
      { url: "https://x/old-page", status: 404, foundOn: "https://x/" },
    ]);
    expect(md).toMatch(/## Broken links \(1\)/);
    expect(md).toMatch(/\| `\/old-page` \| 404 \| `\/` \|/);
    expect(md).toContain("| 1 | **0** | 0 |");
  });

  it("flattens hostile URLs so they cannot break the table", () => {
    // Unparseable, so shortPath returns it raw; a parseable URL can still carry a bare `|`.
    const md = generateScanReport("https://x/", [], ["https://x/"], [], undefined, [
      { url: "a`|b\nc", status: 404, foundOn: "https://x/p|q" },
    ]);
    const row = md.split("\n").find((l) => l.includes("| 404 |"))!;
    expect(row).toContain("a'\\|b c");
    expect(row).toContain("/p\\|q");
    expect(row).not.toContain("a`");
  });

  it("escapes a backslash so it cannot cancel the pipe escape", () => {
    const md = generateScanReport("https://x/", [], ["https://x/"], [], undefined, [
      { url: "a\\|b", status: 404, foundOn: "https://x/" },
    ]);
    const row = md.split("\n").find((l) => l.includes("| 404 |"))!;
    expect(row).toContain("a\\\\\\|b");
  });

  it("adds no broken-link section when every link loaded", () => {
    expect(generateScanReport("https://x/", [], ["https://x/"])).not.toMatch(/Broken links/);
  });
});

describe("generateScanReport axe fix line", () => {
  const axe = (recommendation: string) => ({
    severity: "serious" as const,
    category: "accessibility" as const,
    title: "Images must have alternate text",
    description: "Ensures img elements have alternate text",
    recommendation,
    pageUrl: "https://x/",
    ruleId: "image-alt",
    target: "img",
  });

  it("labels a stored url sentence as a link, not as a fix", () => {
    const md = generateScanReport("https://x/", [axe("See https://dequeuniversity.com/rules/axe/4.13/image-alt for remediation guidance.")], ["https://x/"]);
    expect(md).toContain("> **Learn more:** https://dequeuniversity.com/rules/axe/4.13/image-alt");
    expect(md).not.toContain("**Fix:**");
  });

  it("keeps a concrete recommendation under Fix", () => {
    const md = generateScanReport("https://x/", [axe("Add an alt attribute.")], ["https://x/"]);
    expect(md).toContain("> **Fix:** Add an alt attribute.");
  });
});

describe("generateScanReport needs review", () => {
  it("flattens hostile selectors so they cannot break the table", () => {
    const md = generateScanReport("https://x/", [], ["https://x/"], [], undefined, [], [{
      severity: "serious", category: "accessibility", title: "Links with the same name",
      description: "d", recommendation: "r", pageUrl: "https://x/", ruleId: "identical-links-same-purpose",
      target: "a`|b\nc",
    }]);
    const row = md.split("\n").find((l) => l.includes("identical-links-same-purpose"))!;
    expect(row).toContain("a'\\|b c");
    expect(row).not.toContain("a`");
  });
});
