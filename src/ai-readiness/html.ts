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
  const types = new Set<string>();
  let blocks = 0;
  let invalid = 0;
  let untyped = 0;
  for (const t of tokenize(html)) {
    // A block cut off by the size cap is not counted, so it does not read as broken JSON.
    if (t.name !== "script" || !t.closed) continue;
    if (!/\btype\s*=\s*["']?\s*application\/ld\+json/i.test(t.tag)) continue;
    blocks++;
    let data: unknown;
    try {
      data = JSON.parse(t.body.trim());
    } catch {
      invalid++;
      continue;
    }
    const found = new Set<string>();
    collectTypes(data, found);
    if (found.size === 0) untyped++;
    for (const type of found) types.add(type);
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
  let title = "";
  let description = "";
  let canonical = "";
  let inHead = true;
  for (const t of tokenize(html)) {
    if (t.name === "/head" || t.name === "body") inHead = false;
    else if (t.name === "title" && inHead && t.closed && !title) {
      title = decodeEntities(t.body).replace(/\s+/g, " ").trim();
    } else if (t.name === "meta" && !description) {
      if (attr(t.tag, "name")?.trim().toLowerCase() === "description") {
        description = decodeEntities(attr(t.tag, "content") ?? "").trim();
      }
    } else if (t.name === "link" && !canonical) {
      if (attr(t.tag, "rel")?.toLowerCase().split(/\s+/).includes("canonical")) {
        canonical = (attr(t.tag, "href") ?? "").trim();
      }
    }
  }
  return { title, description, canonical };
}

// Attributes are matched so that a ">" or "<script" inside a quoted value does not end the tag.
const ATTRS = `(?:[^>=]|=(?!\\s*["'])|=\\s*"[^"]*"|=\\s*'[^']*')*`;
// One left-to-right pass, so whatever opens first wins: "<!--" inside a script is just script text,
// and "<script" inside a comment is just comment text. Every alternative that fails to find its end
// runs to the end of the document, so no part of the page is scanned again and the pass stays linear.
const TOKENS = new RegExp(
  [
    `<!--(?:-?>|[\\s\\S]*?(?:--!?>|$))`, // comment
    `<[!?][^>]*(?:>|$)`, // doctype and other declarations
    `<svg(?![^\\s/>])${ATTRS}(?<=/)>`, // self-closing svg has no end tag
    `(?<open><(?<element>script|style|noscript|template|svg|title|textarea)(?![^\\s/>])${ATTRS}>)(?<body>[\\s\\S]*?)(?<close></\\k<element>(?![^\\s/>])[^>]*(?:>|$)|$)`,
    `</?[a-z]${ATTRS}>`, // any other tag
    `</?[a-z][\\s\\S]*$`, // tag cut off before its ">"
  ].join("|"),
  "gi",
);

interface Token {
  /** Lowercase tag name, "/name" for an end tag, or "" for text and comments. */
  name: string;
  /** The start or end tag itself, with its attributes. */
  tag: string;
  /** Text, or the content of an element whose content is not parsed as page markup. */
  body: string;
  /** False when the element was cut off before its end tag. */
  closed: boolean;
}

/** Every reader goes through this, so markup in a comment, script or template never counts. */
function* tokenize(html: string): Generator<Token> {
  let end = 0;
  for (const m of html.matchAll(TOKENS)) {
    if (m.index > end) yield { name: "", tag: "", body: html.slice(end, m.index), closed: true };
    end = m.index + m[0].length;
    const { open, element, body = "", close = "" } = m.groups ?? {};
    if (open && element) {
      yield { name: element.toLowerCase(), tag: open, body, closed: close.endsWith(">") };
    } else if (m[0].endsWith(">")) {
      const name = /^<(\/?[a-z][^\s/>]*)/i.exec(m[0])?.[1];
      yield { name: name?.toLowerCase() ?? "", tag: m[0], body: "", closed: true };
    } else {
      yield { name: "", tag: "", body: " ", closed: false };
    }
  }
  if (end < html.length) yield { name: "", tag: "", body: html.slice(end), closed: true };
}

/** Text a crawler that does not run JavaScript would see in the raw HTML. */
export function visibleText(html: string): string {
  const parts: string[] = [];
  let headStart = -1;
  for (const t of tokenize(html)) {
    if (t.name === "head" && headStart < 0) headStart = parts.length;
    else if (t.name === "/head" && headStart >= 0) {
      parts.length = headStart;
      headStart = -1;
    }
    parts.push(t.name === "" || t.name === "title" || t.name === "textarea" ? t.body : "", " ");
  }
  return decodeEntities(parts.join("")).replace(/\s+/g, " ").trim();
}
