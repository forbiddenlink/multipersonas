import type { UrlGuardOptions } from "../security/url-guard.js";
import { guardedGet, type FetchResult } from "./fetch.js";
import { extractHead, extractJsonLd, visibleText } from "./html.js";
import { AI_CRAWLERS, evaluateRobots, parseRobots, type CrawlerStatus } from "./robots.js";

/**
 * AI readiness: a deterministic, keyless check of whether a site is ready for AI
 * crawlers and agents. No model calls. Every request goes through the SSRF guard.
 */

export type CheckStatus = "pass" | "warn" | "fail";

export interface CheckItem {
  id: string;
  label: string;
  status: CheckStatus;
  /** One line saying what was found. */
  reason: string;
  /** One line saying what to do about it. Also set on passes, as the thing to keep. */
  fix: string;
}

export interface AiReadinessReport {
  target: string;
  items: CheckItem[];
  summary: Record<CheckStatus, number>;
  crawlers: CrawlerStatus[];
  /** True when /llms-full.txt exists. Informational only, never scored. */
  llmsFullTxt: boolean;
}

export interface AiReadinessOptions {
  /** Injected for tests. Defaults to global fetch. */
  fetch?: typeof fetch;
  urlGuard?: UrlGuardOptions;
  timeoutMs?: number;
}

/** Below this many words of visible text in the raw HTML, the page is probably built by JavaScript. */
export const MIN_SERVER_WORDS = 50;
/** Below this, the page is effectively an empty shell. */
export const SHELL_WORDS = 5;
const MAX_LISTED_SITEMAPS = 3;

/**
 * Reasons quote the scanned page, which could otherwise send terminal escape codes or put a
 * forged result or a CI workflow command on its own line. Zero-width joiners stay, for emoji.
 */
const oneLine = (s: string): string => s.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, " ").trim();

const item = (id: string, label: string, status: CheckStatus, reason: string, fix: string): CheckItem => ({ id, label, status, reason: oneLine(reason), fix });

function describeFailure(r: FetchResult): string {
  return r.status === 0 ? `could not be fetched (${r.error ?? "unknown error"})` : `returned HTTP ${r.status}`;
}

const wordCount = (s: string) => (s ? s.split(/\s+/).length : 0);

// --- llms.txt ---

function checkLlmsTxt(r: FetchResult, full: FetchResult): CheckItem {
  const label = "llms.txt";
  const fix = "Serve /llms.txt as text/plain or text/markdown: a '# Site name' line, a one-line summary, then links to your key pages. See llmstxt.org.";
  const fullNote = full.status === 200 ? " /llms-full.txt is also present." : "";

  if (r.status !== 200) return item("llms-txt", label, "fail", `/llms.txt ${describeFailure(r)}.`, fix);
  const looksHtml = /html/i.test(r.contentType) || /^\s*<(!doctype|html)\b/i.test(r.body);
  if (looksHtml) {
    return item("llms-txt", label, "fail", "/llms.txt returns an HTML page, probably your app's catch-all route, not a text file.", fix);
  }
  const outsideFences = r.body.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
  const hasTitle = /^#[ \t]+\S/m.test(outsideFences);
  const hasLink = /\[[^[\]]+\]\([^)\s]+/.test(outsideFences);
  if (!hasTitle && !hasLink) return item("llms-txt", label, "warn", "/llms.txt exists but has no '# Title' heading and no links.", fix);
  if (!hasTitle) return item("llms-txt", label, "warn", "/llms.txt has no top-level '# Title' heading.", fix);
  if (!hasLink) return item("llms-txt", label, "warn", "/llms.txt has a title but no markdown links to your pages.", fix);
  if (r.contentType && !/^text\//i.test(r.contentType)) {
    return item("llms-txt", label, "warn", `/llms.txt is valid but served as ${r.contentType.split(";")[0]}.${fullNote}`, fix);
  }
  return item("llms-txt", label, "pass", `/llms.txt has a title and links.${fullNote}`, "Keep it in step with your site's key pages.");
}

// --- robots.txt ---

function checkRobots(r: FetchResult, crawlers: CrawlerStatus[]): CheckItem {
  const label = "AI crawler access (robots.txt)";
  const fix = "To let AI crawlers in, remove 'Disallow: /' for the listed agents in robots.txt. If the block is deliberate, no action is needed.";
  if (r.status === 0 || r.status >= 500) {
    return item("robots-ai-crawlers", label, "warn", `/robots.txt ${describeFailure(r)}. Crawlers may treat the whole site as off limits.`, "Make /robots.txt return 200, or a 404 if you have no rules.");
  }
  const blocked = crawlers.filter((c) => c.access === "blocked");
  const partial = crawlers.filter((c) => c.access === "partial");
  if (blocked.length > 0) {
    return item("robots-ai-crawlers", label, "warn", `Blocked: ${blocked.map((c) => c.agent).join(", ")} (${blocked.length} of ${crawlers.length}). This may be intentional.`, fix);
  }
  const base = r.status === 200 ? `All ${crawlers.length} AI crawlers are allowed on the homepage` : `No /robots.txt (HTTP ${r.status}), so all ${crawlers.length} AI crawlers are allowed`;
  const note = partial.length > 0 ? `; ${partial.map((c) => c.agent).join(", ")} have path restrictions` : "";
  return item("robots-ai-crawlers", label, "pass", `${base}${note}.`, "Re-check this if you add broad Disallow rules later.");
}

// --- homepage ---

function homepageFailures(home: FetchResult): CheckItem[] | null {
  const bad = home.status !== 200 || /^(application\/json|image\/|application\/pdf)/i.test(home.contentType);
  if (!bad) return null;
  const why = home.status !== 200 ? describeFailure(home) : `is not HTML (${home.contentType.split(";")[0]})`;
  const reason = `The homepage ${why}.`;
  const fix = "Make the page return 200 with an HTML document to a plain GET with no cookies.";
  return [
    item("json-ld", "JSON-LD structured data", "fail", reason, fix),
    item("title", "<title>", "fail", reason, fix),
    item("meta-description", "Meta description", "fail", reason, fix),
    item("canonical", "Canonical link", "fail", reason, fix),
    item("server-rendered-content", "Content in server HTML", "fail", reason, fix),
  ];
}

function checkHomepage(html: string): CheckItem[] {
  const out: CheckItem[] = [];

  const ld = extractJsonLd(html);
  const ldFix = 'Add a <script type="application/ld+json"> block with an @type such as Organization, WebSite or Product. See schema.org.';
  if (ld.blocks === 0) {
    out.push(item("json-ld", "JSON-LD structured data", "warn", "No JSON-LD found on the homepage.", ldFix));
  } else if (ld.blocks === ld.invalid) {
    out.push(item("json-ld", "JSON-LD structured data", "fail", `${ld.invalid} JSON-LD block(s) found but none parse as JSON.`, "Fix the JSON syntax in your ld+json script. Validate it at validator.schema.org."));
  } else if (ld.types.length === 0) {
    out.push(item("json-ld", "JSON-LD structured data", "warn", "JSON-LD parses but declares no @type.", ldFix));
  } else {
    const bad = ld.invalid > 0 ? ` (${ld.invalid} other block(s) are invalid JSON)` : "";
    out.push(item("json-ld", "JSON-LD structured data", ld.invalid > 0 ? "warn" : "pass", `JSON-LD types: ${ld.types.join(", ")}${bad}.`, ld.invalid > 0 ? "Fix or remove the invalid ld+json block." : "Keep the data in step with the visible page."));
  }

  const head = extractHead(html);
  out.push(head.title
    ? item("title", "<title>", "pass", `Title is "${head.title.slice(0, 80)}".`, "Keep it unique and descriptive.")
    : item("title", "<title>", "fail", "The homepage has no <title> text.", "Add a short, descriptive <title> to <head>."));
  out.push(head.description
    ? item("meta-description", "Meta description", "pass", `Description is ${head.description.length} characters.`, "Keep it to a clear sentence or two.")
    : item("meta-description", "Meta description", "warn", "No meta description on the homepage.", 'Add <meta name="description" content="..."> to <head>.'));
  out.push(head.canonical
    ? item("canonical", "Canonical link", "pass", `Canonical is ${head.canonical}.`, "Make sure it points at the preferred URL.")
    : item("canonical", "Canonical link", "warn", "No canonical link on the homepage.", 'Add <link rel="canonical" href="https://your-site/"> to <head>.'));

  const words = wordCount(visibleText(html));
  const ssrFix = "Render the main content on the server (SSR, static generation or prerendering) so crawlers that do not run JavaScript can read it.";
  if (words < SHELL_WORDS) {
    out.push(item("server-rendered-content", "Content in server HTML", "fail", `Only ${words} word(s) of visible text in the raw HTML: this looks like an empty JavaScript shell.`, ssrFix));
  } else if (words < MIN_SERVER_WORDS) {
    out.push(item("server-rendered-content", "Content in server HTML", "warn", `Only ${words} words of visible text in the raw HTML (under ${MIN_SERVER_WORDS}). Most AI crawlers do not run JavaScript.`, ssrFix));
  } else {
    out.push(item("server-rendered-content", "Content in server HTML", "pass", `${words} words of visible text in the raw HTML.`, "Keep key content out of client-only rendering."));
  }
  return out;
}

// --- sitemap ---

const looksLikeSitemap = (body: string) => /<(urlset|sitemapindex)\b/i.test(body);

function checkSitemap(tried: FetchResult[]): CheckItem {
  const label = "sitemap.xml";
  const fix = "Publish a sitemap at /sitemap.xml and add a 'Sitemap: https://your-site/sitemap.xml' line to robots.txt.";
  const good = tried.find((r) => r.status === 200 && looksLikeSitemap(r.body));
  if (good) return item("sitemap", label, "pass", `Sitemap found at ${good.url}.`, "Keep it in step with your published pages.");
  const odd = tried.find((r) => r.status === 200);
  if (odd) return item("sitemap", label, "warn", `${odd.url} returns 200 but is not a <urlset> or <sitemapindex> document.`, fix);
  return item("sitemap", label, "fail", `No sitemap reachable (${tried.map((t) => `${t.url} ${t.status === 0 ? "error" : t.status}`).join(", ")}).`, fix);
}

// --- entry point ---

export async function checkAiReadiness(url: string, options: AiReadinessOptions = {}): Promise<AiReadinessReport> {
  const origin = new URL(url).origin;
  const get = (u: string) => guardedGet(u, { fetch: options.fetch, urlGuard: options.urlGuard, timeoutMs: options.timeoutMs });

  const [home, llms, llmsFull, robots] = await Promise.all([
    get(url),
    get(`${origin}/llms.txt`),
    get(`${origin}/llms-full.txt`),
    get(`${origin}/robots.txt`),
  ]);

  const robotsUsable = robots.status === 200;
  const parsed = parseRobots(robotsUsable ? robots.body : "");
  const crawlers = evaluateRobots(parsed, AI_CRAWLERS);

  const candidates = [...new Set([...parsed.sitemaps.slice(0, MAX_LISTED_SITEMAPS), `${origin}/sitemap.xml`])];
  const tried: FetchResult[] = [];
  for (const c of candidates) {
    const r = await get(c);
    tried.push(r);
    if (r.status === 200 && looksLikeSitemap(r.body)) break;
  }

  const homeItems = homepageFailures(home) ?? checkHomepage(home.body);
  const items = [
    checkLlmsTxt(llms, llmsFull),
    checkRobots(robots, crawlers),
    ...homeItems,
    checkSitemap(tried),
  ];
  const summary: Record<CheckStatus, number> = { pass: 0, warn: 0, fail: 0 };
  for (const i of items) summary[i.status]++;
  return { target: url, items, summary, crawlers, llmsFullTxt: llmsFull.status === 200 && !/html/i.test(llmsFull.contentType) };
}
