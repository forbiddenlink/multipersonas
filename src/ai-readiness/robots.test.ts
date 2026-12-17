import { describe, it, expect } from "vitest";
import { AI_CRAWLERS, evaluateRobots, parseRobots } from "./robots.js";

const status = (txt: string, agent: string) => {
  const r = evaluateRobots(parseRobots(txt), [agent])[0];
  if (!r) throw new Error("no result");
  return r;
};

describe("parseRobots / evaluateRobots", () => {
  it("lists the ten AI crawlers from the brief", () => {
    expect(AI_CRAWLERS).toEqual([
      "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User",
      "Claude-SearchBot", "PerplexityBot", "Google-Extended", "CCBot", "Applebot-Extended",
    ]);
  });

  it("treats an empty file as allowed for everyone", () => {
    expect(status("", "GPTBot")).toMatchObject({ access: "allowed", source: "default" });
  });

  it("blocks a bot named in its own group with Disallow: /", () => {
    const r = status("User-agent: GPTBot\nDisallow: /\n", "GPTBot");
    expect(r).toMatchObject({ access: "blocked", source: "named" });
  });

  it("matches agent names case-insensitively", () => {
    expect(status("user-agent: gptbot\ndisallow: /\n", "GPTBot").access).toBe("blocked");
  });

  it("falls back to the * group when the bot has no group of its own", () => {
    const r = status("User-agent: *\nDisallow: /\n", "ClaudeBot");
    expect(r).toMatchObject({ access: "blocked", source: "wildcard" });
  });

  it("prefers the named group over *, even when * blocks everything", () => {
    const txt = "User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n";
    expect(status(txt, "GPTBot")).toMatchObject({ access: "allowed", source: "named" });
    expect(status(txt, "CCBot")).toMatchObject({ access: "blocked", source: "wildcard" });
  });

  it("shares rules across consecutive User-agent lines", () => {
    const txt = "User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n";
    expect(status(txt, "GPTBot").access).toBe("blocked");
    expect(status(txt, "CCBot").access).toBe("blocked");
    expect(status(txt, "ClaudeBot").access).toBe("allowed");
  });

  it("merges two groups that name the same agent", () => {
    const txt = "User-agent: GPTBot\nAllow: /public\n\nUser-agent: GPTBot\nDisallow: /\n";
    expect(status(txt, "GPTBot").access).toBe("blocked");
  });

  it("treats an empty Disallow as allow all", () => {
    expect(status("User-agent: GPTBot\nDisallow:\n", "GPTBot").access).toBe("allowed");
  });

  it("lets a longer Allow beat a shorter Disallow, and Allow win ties", () => {
    expect(status("User-agent: *\nDisallow: /\nAllow: /\n", "GPTBot").access).toBe("allowed");
    expect(status("User-agent: *\nAllow: /\nDisallow: /\n", "GPTBot").access).toBe("allowed");
  });

  it("reports a partial block when only some paths are disallowed", () => {
    const r = status("User-agent: GPTBot\nDisallow: /private/\n", "GPTBot");
    expect(r).toMatchObject({ access: "partial" });
  });

  it("treats Disallow: /* as blocking the root", () => {
    expect(status("User-agent: GPTBot\nDisallow: /*\n", "GPTBot").access).toBe("blocked");
  });

  it("ignores comments, CRLF line endings, a BOM, and unknown directives", () => {
    const txt = "﻿# hi\r\nUser-agent: GPTBot # the bot\r\nCrawl-delay: 5\r\nDisallow: / # all\r\n";
    expect(status(txt, "GPTBot").access).toBe("blocked");
  });

  it("does not let a rule leak across a blank line into a different group", () => {
    const txt = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: CCBot\nAllow: /\n";
    expect(status(txt, "CCBot").access).toBe("allowed");
  });

  it("does not treat a rule line before any User-agent as applying to anyone", () => {
    expect(status("Disallow: /\nUser-agent: CCBot\nAllow: /\n", "GPTBot").access).toBe("allowed");
  });

  it("collects Sitemap lines", () => {
    const p = parseRobots("Sitemap: https://example.com/a.xml\nUser-agent: *\nDisallow:\nsitemap: https://example.com/b.xml\n");
    expect(p.sitemaps).toEqual(["https://example.com/a.xml", "https://example.com/b.xml"]);
  });
});
