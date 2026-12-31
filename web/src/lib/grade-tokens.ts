export const GRADE_TOKEN_STORAGE_KEY = "pa.gradeTokens.v1";
export const MAX_GRADE_TOKENS = 20;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseGradeTokens(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const token = item.trim().toLowerCase();
    if (!UUID_RE.test(token) || seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
    if (tokens.length >= MAX_GRADE_TOKENS) break;
  }
  return tokens;
}

/**
 * The grade token in what a user pasted: a /grade/<token> link (any host, scheme optional)
 * or the bare token. Null when it is neither, so the form can say so before any request.
 */
export function gradeTokenFromInput(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const fromLink = /\/grade\/([^/?#\s]+)/i.exec(text);
  const candidate = (fromLink?.[1] ?? text).toLowerCase();
  return UUID_RE.test(candidate) ? candidate : null;
}

/** Confirmation shown after grades attach to the account. */
export function claimedMessage(count: number): string {
  return `${count} grade${count === 1 ? "" : "s"} saved to your account.`;
}

function readStore(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return parseGradeTokens(JSON.parse(localStorage.getItem(GRADE_TOKEN_STORAGE_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

function writeStore(tokens: string[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(GRADE_TOKEN_STORAGE_KEY, JSON.stringify(tokens.slice(0, MAX_GRADE_TOKENS)));
  } catch {
    // Private mode / quota — remembering grades is best-effort.
  }
}

export function rememberGradeToken(token: string): void {
  const [parsed] = parseGradeTokens([token]);
  if (!parsed) return;
  writeStore([parsed, ...readStore().filter((existing) => existing !== parsed)]);
}

export function readRememberedGradeTokens(): string[] {
  return readStore();
}

export function clearRememberedGradeTokens(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(GRADE_TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

const GRADE_EMAIL_REQUEST_KEY = "pa.gradeEmailRequest.v1";

export function rememberGradeEmailRequest(token: string, status: string | undefined): void {
  try {
    // A tab-local acknowledgement for the most recent grade. Never store the address.
    sessionStorage.setItem(GRADE_EMAIL_REQUEST_KEY, JSON.stringify({
      token,
      accepted: status === "saved",
      // Someone asked first: this address was not saved.
      existing: status === "exists",
    }));
  } catch {
    // Storage may be unavailable.
  }
}

export function readGradeEmailRequest(token: string): "accepted" | "exists" | "unconfirmed" | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(GRADE_EMAIL_REQUEST_KEY) ?? "null");
    if (value?.token !== token) return null;
    if (value.existing === true) return "exists";
    return value.accepted === true ? "accepted" : "unconfirmed";
  } catch {
    return null;
  }
}
