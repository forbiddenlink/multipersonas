import { describe, it, expect } from "vitest";
import { checkAiReadiness, type AiReadinessReport } from "./index.js";
import { fakeFetch, testOptions, GOOD_HTML, GOOD_LLMS } from "./test-helpers.js";

const SITE = "https://example.com";
const HTML = { type: "text/html; charset=utf-8" };
const TEXT = { type: "text/plain; charset=utf-8" };
const XML = { type: "application/xml" };
const SITEMAP = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/</loc></url></urlset>`;

async function run(routes: Parameters<typeof fakeFetch>[0], url = `${SITE}/`) {
  const f = fakeFetch(routes);
  const report = await checkAiReadiness(url, testOptions(f.fetch));
  return { report, calls: f.calls };
}
const item = (r: AiReadinessReport, id: string) => {
  const i = r.items.find((x) => x.id === id);
  if (!i) throw new Error(`no item ${id}`);
  return i;
};

const GOOD = {
  [`${SITE}/`]: { ...HTML, body: GOOD_HTML },
  [`${SITE}/llms.txt`]: { ...TEXT, body: GOOD_LLMS },
  [`${SITE}/robots.txt`]: { ...TEXT, body: "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n" },
  [`${SITE}/sitemap.xml`]: { ...XML, body: SITEMAP },
};

describe("checkAiReadiness: all good", () => {
  it("passes every item and gives a clean summary", async () => {
    const { report } = await run(GOOD);
    for (const i of report.items) expect(i.status, `${i.id}: ${i.reason}`).toBe("pass");
    expect(report.summary).toEqual({ pass: report.items.length, warn: 0, fail: 0 });
    expect(report.target).toBe(`${SITE}/`);
    expect(report.crawlers).toHaveLength(10);
  });

  it("gives every item a reason and a fix hint", async () => {
    const { report } = await run({});
    for (const i of report.items) {
      expect(i.reason.length).toBeGreaterThan(0);
      expect(i.fix.length).toBeGreaterThan(0);
      expect(i.reason).not.toMatch(/—/);
      expect(i.fix).not.toMatch(/—/);
    }
  });
});

describe("llms.txt", () => {
  it("fails when missing", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/llms.txt`]: { status: 404, ...TEXT } });
    expect(item(report, "llms-txt").status).toBe("fail");
  });

  it("fails when an SPA serves HTML at /llms.txt", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/llms.txt`]: { ...HTML, body: GOOD_HTML } });
    const i = item(report, "llms-txt");
    expect(i.status).toBe("fail");
    expect(i.reason).toMatch(/html/i);
  });

  it("warns when there is no top-level heading", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/llms.txt`]: { ...TEXT, body: "## Docs\n- [Guide](https://example.com/g)\n" } });
    const i = item(report, "llms-txt");
    expect(i.status).toBe("warn");
    expect(i.reason).toMatch(/heading/i);
  });

  it("warns when there is a heading but no link", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/llms.txt`]: { ...TEXT, body: "# Acme\n\nJust words.\n" } });
    const i = item(report, "llms-txt");
    expect(i.status).toBe("warn");
    expect(i.reason).toMatch(/link/i);
  });

  it("ignores a # line inside a code fence", async () => {
    const body = "```\n# not a title\n```\n- [Guide](https://example.com/g)\n";
    const { report } = await run({ ...GOOD, [`${SITE}/llms.txt`]: { ...TEXT, body } });
    expect(item(report, "llms-txt").status).toBe("warn");
  });

  it("accepts text/markdown", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/llms.txt`]: { type: "text/markdown", body: GOOD_LLMS } });
    expect(item(report, "llms-txt").status).toBe("pass");
  });

  it("notes llms-full.txt when present, and its absence is not a problem", async () => {
    const withFull = await run({ ...GOOD, [`${SITE}/llms-full.txt`]: { ...TEXT, body: "# Full\nlots" } });
    expect(item(withFull.report, "llms-txt").reason).toMatch(/llms-full\.txt/);
    expect(withFull.report.llmsFullTxt).toBe(true);
    const without = await run(GOOD);
    expect(without.report.llmsFullTxt).toBe(false);
    expect(item(without.report, "llms-txt").status).toBe("pass");
  });
});

describe("robots.txt AI crawlers", () => {
  it("passes when robots.txt is missing (default is allow)", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/robots.txt`]: { status: 404 } });
    expect(item(report, "robots-ai-crawlers").status).toBe("pass");
    expect(report.crawlers.every((c) => c.access === "allowed")).toBe(true);
  });

  it("warns, never fails, when crawlers are blocked, and names them", async () => {
    const robots = "User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n";
    const { report } = await run({ ...GOOD, [`${SITE}/robots.txt`]: { ...TEXT, body: robots } });
    const i = item(report, "robots-ai-crawlers");
    expect(i.status).toBe("warn");
    expect(i.reason).toContain("GPTBot");
    expect(i.reason).toContain("CCBot");
    expect(report.crawlers.filter((c) => c.access === "blocked").map((c) => c.agent)).toEqual(["GPTBot", "CCBot"]);
  });

  it("warns for every crawler when * blocks all", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/robots.txt`]: { ...TEXT, body: "User-agent: *\nDisallow: /\n" } });
    expect(item(report, "robots-ai-crawlers").status).toBe("warn");
    expect(report.crawlers.every((c) => c.access === "blocked" && c.source === "wildcard")).toBe(true);
  });

  it("warns when robots.txt cannot be read (server error)", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/robots.txt`]: { status: 503 } });
    expect(item(report, "robots-ai-crawlers").status).toBe("warn");
  });
});

describe("structured data and head tags", () => {
  const page = (head: string, body = GOOD_HTML.match(/<body>[\s\S]*<\/body>/)![0]) =>
    ({ ...GOOD, [`${SITE}/`]: { ...HTML, body: `<html><head>${head}</head>${body}</html>` } });

  it("json-ld: warns when absent", async () => {
    const { report } = await run(page("<title>T</title>"));
    expect(item(report, "json-ld").status).toBe("warn");
  });

  it("json-ld: fails when every block is unparseable", async () => {
    const { report } = await run(page(`<script type="application/ld+json">{nope</script>`));
    expect(item(report, "json-ld").status).toBe("fail");
  });

  it("json-ld: warns when valid JSON has no @type", async () => {
    const { report } = await run(page(`<script type="application/ld+json">{"name":"x"}</script>`));
    expect(item(report, "json-ld").status).toBe("warn");
  });

  it("json-ld: passes and lists types", async () => {
    const { report } = await run(GOOD);
    expect(item(report, "json-ld").reason).toContain("Organization");
  });

  it("title: fails when missing, passes when present", async () => {
    expect(item((await run(page(""))).report, "title").status).toBe("fail");
    expect(item((await run(GOOD)).report, "title").status).toBe("pass");
  });

  it("meta description: warns when missing", async () => {
    expect(item((await run(page("<title>T</title>"))).report, "meta-description").status).toBe("warn");
  });

  it("canonical: warns when missing", async () => {
    expect(item((await run(page("<title>T</title>"))).report, "canonical").status).toBe("warn");
  });
});

describe("document title", () => {
  it("fails a page whose only title belongs to an SVG", async () => {
    const body = GOOD_HTML.replace("<title>Acme Widgets</title>", "").replace("<main>", "<svg><title>Menu</title></svg><main>");
    const { report } = await run({ ...GOOD, [`${SITE}/`]: { ...HTML, body } });
    expect(item(report, "title").status).toBe("fail");
  });
});

describe("server-rendered content", () => {
  it("fails when the homepage is an empty JS shell", async () => {
    const shell = `<html><head><title>App</title></head><body><div id="root"></div><script src="/a.js"></script></body></html>`;
    const { report } = await run({ ...GOOD, [`${SITE}/`]: { ...HTML, body: shell } });
    const i = item(report, "server-rendered-content");
    expect(i.status).toBe("fail");
    expect(i.fix).toMatch(/server|static|prerender/i);
  });

  it("fails an empty JS shell whose inline script is cut off by the response size cap", async () => {
    const state = `window.__STATE__ = "${"lorem ipsum ".repeat(100_000)}";`;
    const shell = `<html><head><title>App</title></head><body><div id="root"></div><script>${state}</script></body></html>`;
    const { report } = await run({ ...GOOD, [`${SITE}/`]: { ...HTML, body: shell } });
    expect(item(report, "server-rendered-content").status).toBe("fail");
  });

  it("warns when there is only a little text", async () => {
    const thin = `<html><head><title>T</title></head><body><p>${"word ".repeat(20)}</p></body></html>`;
    const { report } = await run({ ...GOOD, [`${SITE}/`]: { ...HTML, body: thin } });
    expect(item(report, "server-rendered-content").status).toBe("warn");
  });

  it("passes with plenty of text", async () => {
    expect(item((await run(GOOD)).report, "server-rendered-content").status).toBe("pass");
  });
});

describe("sitemap", () => {
  it("uses the Sitemap: line from robots.txt", async () => {
    const robots = "User-agent: *\nAllow: /\nSitemap: https://example.com/maps/main.xml\n";
    const { report, calls } = await run({
      ...GOOD,
      [`${SITE}/robots.txt`]: { ...TEXT, body: robots },
      [`${SITE}/maps/main.xml`]: { ...XML, body: SITEMAP },
      [`${SITE}/sitemap.xml`]: { status: 404 },
    });
    expect(item(report, "sitemap").status).toBe("pass");
    expect(calls).toContain(`${SITE}/maps/main.xml`);
  });

  it("falls back to /sitemap.xml when robots.txt has no Sitemap line", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/robots.txt`]: { ...TEXT, body: "User-agent: *\nAllow: /\n" } });
    expect(item(report, "sitemap").status).toBe("pass");
  });

  it("accepts a sitemap index", async () => {
    const idx = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://example.com/a.xml</loc></sitemap></sitemapindex>`;
    const { report } = await run({ ...GOOD, [`${SITE}/sitemap.xml`]: { ...XML, body: idx } });
    expect(item(report, "sitemap").status).toBe("pass");
  });

  it("fails when no sitemap is reachable", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/sitemap.xml`]: { status: 404 } });
    expect(item(report, "sitemap").status).toBe("fail");
  });

  it("warns when the URL answers 200 but is not a sitemap", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/sitemap.xml`]: { ...HTML, body: GOOD_HTML } });
    expect(item(report, "sitemap").status).toBe("warn");
  });
});

describe("unreachable homepage and safety", () => {
  it("fails the homepage-derived items when the homepage returns an error", async () => {
    const { report } = await run({ ...GOOD, [`${SITE}/`]: { status: 500, ...HTML } });
    for (const id of ["json-ld", "title", "meta-description", "canonical", "server-rendered-content"]) {
      expect(item(report, id).status).toBe("fail");
      expect(item(report, id).reason).toMatch(/homepage/i);
    }
    expect(item(report, "llms-txt").status).toBe("pass");
  });

  it("checks root files at the origin even when given a deep URL", async () => {
    const { report, calls } = await run(GOOD, `${SITE}/docs/page?x=1`);
    expect(calls).toContain(`${SITE}/llms.txt`);
    expect(report.target).toBe(`${SITE}/docs/page?x=1`);
  });

  it("follows a redirect, re-checking the destination", async () => {
    const { report } = await run({
      ...GOOD,
      [`${SITE}/llms.txt`]: { status: 301, headers: { location: "https://example.com/ai/llms.txt" } },
      [`${SITE}/ai/llms.txt`]: { ...TEXT, body: GOOD_LLMS },
    });
    expect(item(report, "llms-txt").status).toBe("pass");
  });

  it("refuses a redirect into a private address", async () => {
    const f = fakeFetch({
      ...GOOD,
      [`${SITE}/llms.txt`]: { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } },
    });
    const report = await checkAiReadiness(`${SITE}/`, { fetch: f.fetch });
    expect(f.calls.some((c) => c.includes("169.254"))).toBe(false);
    expect(item(report, "llms-txt").status).toBe("fail");
  });

  it("turns a network error into a failed item instead of throwing", async () => {
    const boom = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
    const report = await checkAiReadiness(`${SITE}/`, testOptions(boom));
    expect(item(report, "llms-txt").status).toBe("fail");
  });

  it("makes no LLM or non-fetch network calls (source guard)", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const dir = new URL("./", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.includes("test"))) {
      expect(readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(/anthropic|generateText|ANTHROPIC/);
    }
  });
});
