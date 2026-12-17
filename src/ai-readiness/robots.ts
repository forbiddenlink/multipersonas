/**
 * robots.txt parsing for AI crawlers.
 *
 * Follows RFC 9309 where it matters here: consecutive User-agent lines share one
 * rule group, a group that names the bot beats the `*` group, the longest matching
 * rule wins, and Allow wins a tie. Only the root path "/" decides blocked vs
 * allowed; a bot with some other Disallow rule is reported as "partial".
 */

export const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "PerplexityBot",
  "Google-Extended",
  "CCBot",
  "Applebot-Extended",
] as const;

export interface RobotsRule {
  allow: boolean;
  path: string;
}

export interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
}

export interface ParsedRobots {
  groups: RobotsGroup[];
  sitemaps: string[];
}

export type CrawlerAccess = "allowed" | "blocked" | "partial";
/** Which group decided: the bot's own, the `*` fallback, or none (no robots rules apply). */
export type CrawlerSource = "named" | "wildcard" | "default";

export interface CrawlerStatus {
  agent: string;
  access: CrawlerAccess;
  source: CrawlerSource;
}

export function parseRobots(text: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | null = null;
  let currentHasRules = false;

  for (const raw of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === "sitemap") {
      if (value) sitemaps.push(value);
    } else if (field === "user-agent") {
      if (!current || currentHasRules) {
        current = { agents: [], rules: [] };
        currentHasRules = false;
        groups.push(current);
      }
      if (value) current.agents.push(value.toLowerCase());
    } else if (field === "allow" || field === "disallow") {
      if (!current) continue;
      currentHasRules = true;
      // An empty Disallow means "allow everything" and carries no restriction.
      if (value) current.rules.push({ allow: field === "allow", path: value });
    }
    // Other directives (Crawl-delay, Host, ...) are irrelevant here.
  }
  return { groups, sitemaps };
}

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`);
}

/** RFC 9309: the longest matching rule wins; Allow wins a tie. No match means allowed. */
function isPathAllowed(rules: RobotsRule[], path: string): boolean {
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    if (!patternToRegExp(rule.path).test(path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow && !best.allow)) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

function rulesFor(parsed: ParsedRobots, agent: string): { rules: RobotsRule[]; source: CrawlerSource } {
  const token = agent.toLowerCase();
  const named = parsed.groups.filter((g) => g.agents.includes(token));
  if (named.length > 0) return { rules: named.flatMap((g) => g.rules), source: "named" };
  const wild = parsed.groups.filter((g) => g.agents.includes("*"));
  if (wild.length > 0) return { rules: wild.flatMap((g) => g.rules), source: "wildcard" };
  return { rules: [], source: "default" };
}

export function evaluateRobots(parsed: ParsedRobots, agents: readonly string[] = AI_CRAWLERS): CrawlerStatus[] {
  return agents.map((agent) => {
    const { rules, source } = rulesFor(parsed, agent);
    let access: CrawlerAccess;
    if (!isPathAllowed(rules, "/")) access = "blocked";
    else if (rules.some((r) => !r.allow && !patternToRegExp(r.path).test("/"))) access = "partial";
    else access = "allowed";
    return { agent, access, source };
  });
}
