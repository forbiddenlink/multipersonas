import { describe, it, expect } from "vitest";
import { extractJsonLd, extractHead, visibleText } from "./html.js";

describe("extractJsonLd", () => {
  it("reads @type from a single object, an array, and a @graph", () => {
    const html = `
      <script type="application/ld+json">{"@type":"Organization"}</script>
      <script type='application/ld+json'>[{"@type":["Product","Thing"]}]</script>
      <script type="application/ld+json">{"@graph":[{"@type":"WebSite"},{"@type":"Person"}]}</script>`;
    const r = extractJsonLd(html);
    expect(r.invalid).toBe(0);
    expect(r.blocks).toBe(3);
    expect(r.types).toEqual(["Organization", "Product", "Thing", "WebSite", "Person"]);
  });

  it("counts unparseable blocks and blocks with no @type separately", () => {
    const html = `<script type="application/ld+json">{oops</script><script type="application/ld+json">{"name":"x"}</script>`;
    const r = extractJsonLd(html);
    expect(r).toMatchObject({ blocks: 2, invalid: 1, types: [], untyped: 1 });
  });

  it("ignores ordinary scripts", () => {
    expect(extractJsonLd(`<script>var a={"@type":"X"}</script>`).blocks).toBe(0);
  });
});

describe("extractHead", () => {
  it("finds title, description and canonical regardless of attribute order and quotes", () => {
    const h = extractHead(`<title> Hi &amp; bye </title><meta content='Desc here' name='description'><link href="/x" rel="canonical">`);
    expect(h).toEqual({ title: "Hi & bye", description: "Desc here", canonical: "/x" });
  });

  it("returns empty strings for blanks and missing tags", () => {
    const h = extractHead(`<title> </title><meta name="description" content="">`);
    expect(h).toEqual({ title: "", description: "", canonical: "" });
  });
});

describe("extractHead title", () => {
  it.each([
    ["an SVG in the body", `<html><head></head><body><svg><title>Menu</title></svg></body></html>`],
    ["an SVG without head or body tags", `<svg><title>Menu</title></svg>`],
    ["a comment", `<head><!-- <title>Old</title> --></head>`],
    ["a script string", `<head><script>var t = "<title>JS</title>";</script></head>`],
    ["a template", `<head><template><title>T</title></template></head>`],
    ["the body", `<head></head><body><title>Late</title></body>`],
  ])("ignores a title inside %s", (_name, html) => {
    expect(extractHead(html).title).toBe("");
  });

  it("reads the head title when an SVG title is also present", () => {
    const h = extractHead(`<head><title>Page</title></head><body><svg><title>Menu</title></svg></body>`);
    expect(h.title).toBe("Page");
  });
});

describe("visibleText", () => {
  it("drops script, style, noscript, comments and tags", () => {
    const t = visibleText(`<body><script>var x = "lots of words here";</script><style>p{}</style><!-- c --><noscript>enable js</noscript><p>Hello <b>big</b> world</p></body>`);
    expect(t).toBe("Hello big world");
  });

  it("returns nothing for an empty JS shell", () => {
    expect(visibleText(`<html><body><div id="root"></div><script src="/app.js"></script></body></html>`)).toBe("");
  });

  it.each([
    ["script", `<script>var a = "many words here";`],
    ["style", `<style>.a{content:"many words here"}`],
    ["comment", `<!-- many words here`],
    ["tag", `<div data-state="many words here`],
  ])("drops an unfinished %s at the end of a truncated document", (_name, tail) => {
    expect(visibleText(`<body><p>Hello</p>${tail}`)).toBe("Hello");
  });

  it("does not let comment or tag text inside a script or attribute hide later content", () => {
    expect(visibleText(`<script>var a = "<!--";</script><p data-x="<script>">Hello</p><svg/><p>world</p>`)).toBe("Hello world");
  });
});
