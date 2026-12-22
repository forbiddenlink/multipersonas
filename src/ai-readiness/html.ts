/** Small, dependency-free HTML helpers. Regex based on purpose: we only read a few well-known tags. */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e.startsWith("#")) {
      const code = e.charAt(1).toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export interface JsonLdSummary {
  /** Number of application/ld+json script blocks. */
  blocks: number;
  /** Blocks that were not valid JSON. */
  invalid: number;
  /** Valid JSON blocks that declare no @type anywhere. */
  untyped: number;
  /** Distinct @type values, in first-seen order. */
  types: string[];
}

function collectTypes(node: unknown, out: Set<string>, depth = 0): void {
  if (depth > 8 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) collectTypes(n, out, depth + 1);
    return;
  }
  const obj = node as Record<string, unknown>;
  const t = obj["@type"];
  if (typeof t === "string") out.add(t);
  else if (Array.isArray(t)) for (const x of t) if (typeof x === "string") out.add(x);
  if (obj["@graph"]) collectTypes(obj["@graph"], out, depth + 1);
}

export function extractJsonLd(html: string): JsonLdSummary {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi;
  const types = new Set<string>();
  let blocks = 0;
  let invalid = 0;
  let untyped = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (!/\btype\s*=\s*["']?\s*application\/ld\+json/i.test(m[1] ?? "")) continue;
    blocks++;
    let data: unknown;
    try {
      data = JSON.parse((m[2] ?? "").trim());
    } catch {
      invalid++;
      continue;
    }
    const found = new Set<string>();
    collectTypes(data, found);
    if (found.size === 0) untyped++;
    for (const t of found) types.add(t);
  }
  return { blocks, invalid, untyped, types: [...types] };
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : undefined;
}

export interface HeadInfo {
  title: string;
  description: string;
  canonical: string;
}

export function extractHead(html: string): HeadInfo {
  // The document title lives in <head>. SVG and template titles are already blanked out.
  const [headPart = ""] = stripNonContent(html).split(/<\/head\b|<body\b/i);
  const t = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(headPart);
  const title = t ? decodeEntities(t[1] ?? "").replace(/\s+/g, " ").trim() : "";

  let description = "";
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (attr(m[0], "name")?.trim().toLowerCase() === "description") {
      description = decodeEntities(attr(m[0], "content") ?? "").trim();
      break;
    }
  }

  let canonical = "";
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(m[0], "rel");
    if (rel && rel.toLowerCase().split(/\s+/).includes("canonical")) {
      canonical = (attr(m[0], "href") ?? "").trim();
      break;
    }
  }
  return { title, description, canonical };
}

// Attributes are matched so that a ">" or "<script" inside a quoted value does not end the tag.
const ATTRS = `(?:[^>=]|=(?!\\s*["'])|=\\s*"[^"]*"|=\\s*'[^']*')*`;
// One left-to-right pass, so whatever opens first wins: "<!--" inside a script is just script text,
// and "<script" inside a comment is just comment text.
const TOKENS = new RegExp(
  [
    `<!--(?:-?>|[\\s\\S]*?(?:--!?>|$))`, // comment
    `<svg(?![^\\s/>])${ATTRS}(?<=/)>`, // self-closing svg has no end tag
    `<(script|style|noscript|template|svg|title|textarea)(?![^\\s/>])${ATTRS}>[\\s\\S]*?(?:</\\1(?![^\\s/>])[^>]*>|$)`,
    `</?[a-z]${ATTRS}>`, // any other tag
    `</?[a-z][\\s\\S]*$`, // tag cut off before its ">"
  ].join("|"),
  "gi",
);

/**
 * Blank out what is never rendered as page content. A response can be cut off by the size cap,
 * so anything left open runs to the end of the document instead of counting as text.
 */
function stripNonContent(html: string): string {
  return html.replace(TOKENS, (token: string, element?: string) => {
    if (element) return /^(title|textarea)$/i.test(element) ? token : " ";
    if (token.startsWith("<!--")) return " ";
    return token.endsWith(">") ? token : " ";
  });
}

/** Text a crawler that does not run JavaScript would see in the raw HTML. */
export function visibleText(html: string): string {
  const stripped = stripNonContent(html)
    .replace(/<head\b[\s\S]*?<\/head\s*>/gi, " ")
    .replace(new RegExp(`<[!?][^>]*>|</?[a-z]${ATTRS}>`, "gi"), " ");
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
}
