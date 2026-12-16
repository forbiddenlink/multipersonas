import type { AiReadinessOptions } from "./index.js";

export interface FakeResponse {
  status?: number;
  body?: string;
  type?: string;
  headers?: Record<string, string>;
}

/** Build a fetch that serves a fixed map of absolute URL to response. Anything else is a 404. */
export function fakeFetch(routes: Record<string, FakeResponse>): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    const r = routes[url];
    if (!r) return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    const headers = new Headers(r.headers);
    if (r.type) headers.set("content-type", r.type);
    return new Response(r.body ?? "", { status: r.status ?? 200, headers });
  }) as typeof fetch;
  return { fetch: impl, calls };
}

/** Options that keep tests offline: injected fetch and a fixed public DNS answer. */
export function testOptions(fetchImpl: typeof fetch): AiReadinessOptions {
  return { fetch: fetchImpl, urlGuard: { resolveHost: async () => ["93.184.216.34"] } };
}

export const GOOD_HTML = `<!doctype html><html lang="en"><head>
<title>Acme Widgets</title>
<meta name="description" content="Widgets for everyone.">
<link rel="canonical" href="https://example.com/">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme"}</script>
</head><body><main><h1>Acme Widgets</h1><p>${"We make widgets that last for years and ship them worldwide. ".repeat(8)}</p></main></body></html>`;

export const GOOD_LLMS = `# Acme\n\n> Widgets.\n\n## Docs\n\n- [Guide](https://example.com/guide): how to start\n`;
