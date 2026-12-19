import { assertUrlAllowed, type UrlGuardOptions } from "../security/url-guard.js";

export interface FetchResult {
  /** HTTP status, or 0 when the request never completed. */
  status: number;
  url: string;
  contentType: string;
  body: string;
  /** Set when status is 0 (blocked, timed out, network error). */
  error?: string;
}

export interface GuardedFetchOptions {
  fetch?: typeof fetch;
  urlGuard?: UrlGuardOptions;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export const USER_AGENT = "personaudit-ai-readiness (+https://personaudit.com)";
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 1_000_000;
const DEFAULT_MAX_REDIRECTS = 5;

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  return Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8");
}

/**
 * GET a URL with SSRF checks on every hop. Redirects are followed by hand so each
 * destination goes through assertUrlAllowed. Never throws: failures come back as status 0.
 *
 * Known gap: assertUrlAllowed resolves the hostname, then fetch resolves it again on
 * connect, so a DNS-rebinding host can pass the check and connect to a private address.
 * This is acceptable while ai-readiness runs only from the CLI, on the user's own machine.
 * Before any hosted caller uses it, route it through the worker's smokescreen egress proxy
 * (docs/ssrf-egress-hardening.md) or pin the resolved address for the connection.
 */
export async function guardedGet(rawUrl: string, opts: GuardedFetchOptions = {}): Promise<FetchResult> {
  const doFetch = opts.fetch ?? fetch;
  const maxRedirects = opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  let url = rawUrl;
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      await assertUrlAllowed(url, opts.urlGuard);
      const res = await doFetch(url, {
        redirect: "manual",
        headers: { "user-agent": USER_AGENT, accept: "text/html,text/plain,application/xml,*/*;q=0.5" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel().catch(() => undefined);
        url = new URL(location, url).href;
        continue;
      }
      return {
        status: res.status,
        url,
        contentType: res.headers.get("content-type") ?? "",
        body: await readCapped(res, opts.maxBytes ?? DEFAULT_MAX_BYTES),
      };
    }
    return { status: 0, url, contentType: "", body: "", error: `more than ${maxRedirects} redirects` };
  } catch (e) {
    return { status: 0, url, contentType: "", body: "", error: e instanceof Error ? e.message : String(e) };
  }
}
