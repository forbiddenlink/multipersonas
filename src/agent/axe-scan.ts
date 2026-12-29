import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "playwright";
import type { Finding } from "./engine.js";
import { defectKey } from "./defect-key.js";
import type { Severity } from "../domain/vocab.js";

/**
 * Deterministic accessibility scanning.
 *
 * This is the part of the report that is fact rather than opinion, so it carries
 * the product. The personas' job is to *reach* states; axe's job is to judge
 * them. Until 2026-07-16 the second half did not happen: axe ran once, on the
 * entry URL, before any persona started. We reached ten authenticated states and
 * scanned the login page — exactly what a free tool already does.
 *
 * Scans are now keyed by (rule, element) rather than by page. A broken link in a
 * nav bar is one defect in one component, not ten defects because it appears on
 * ten pages. `seenOn` records where it showed up, so the fix can be verified.
 */

interface AxeViolation {
  id: string;
  impact: Severity | null;
  description: string;
  help: string;
  helpUrl: string;
  tags: string[];
  nodes: { html: string; target: string[] }[];
}

const impactToSeverity: Record<Severity, Finding["severity"]> = {
  critical: "critical",
  serious: "serious",
  moderate: "moderate",
  minor: "minor",
};

/** Scan whatever state the page is currently in. */
export async function runAxeScan(page: Page): Promise<Finding[]> {
  return (await runAxeScanDetailed(page)).findings;
}

/**
 * Scan and also keep axe's "incomplete" results.
 *
 * axe reports a rule as incomplete when it cannot decide on its own, for example
 * a <video> whose captions it cannot inspect. Those are not defects and must not
 * reach the count, the grade or the gate, but dropping them hid a real failure
 * that Pa11y's axe runner surfaces. They travel as a separate needs-review list.
 */
export async function runAxeScanDetailed(page: Page): Promise<{ findings: Finding[]; needsReview: Finding[] }> {
  try {
    // identical-links-same-purpose carries no WCAG A/AA tag, so the tag filter
    // drops it. axe always reports it as incomplete (it cannot judge purpose),
    // so it lands in needs-review, never in the count. options() must precede
    // withTags(): options() replaces the whole option object, runOnly included.
    const results = await new AxeBuilder({ page })
      .options({ rules: { "identical-links-same-purpose": { enabled: true } } })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"])
      .analyze();

    const url = page.url();
    return {
      findings: toFindings(results.violations as AxeViolation[], url),
      needsReview: [
        ...toFindings((results.incomplete ?? []) as AxeViolation[], url),
        ...toFindings(await findClickableNotFocusable(page), url),
      ],
    };
  } catch (error) {
    // An unavailable analyser is not evidence that a page has no defects. Let
    // callers fail the run rather than publishing a falsely clean report or
    // advancing a CI baseline.
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Accessibility scan failed for ${page.url()}: ${detail}`, { cause: error });
  }
}

/**
 * Elements with an inline click handler that a keyboard user cannot reach.
 *
 * axe has no rule for a <div onclick> with no role and no tabindex, so every
 * axe-based tool misses it. This flags only the inline-attribute case: a
 * listener added with addEventListener is invisible from the DOM, so absence
 * here proves nothing. The element may still have a keyboard path elsewhere,
 * so it goes to needs-review, never to the count.
 */
export const CLICKABLE_NOT_FOCUSABLE = "clickable-not-focusable";

async function findClickableNotFocusable(page: Page): Promise<AxeViolation[]> {
  // No named const or function inside this callback: tsx/esbuild wraps named
  // functions in a __name() helper that does not exist in the browser, and the
  // evaluate throws "__name is not defined". Anonymous inline callbacks only.
  const nodes = await page.evaluate(() => {
    const native = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY", "OPTION", "LABEL"]);
    const interactiveRoles = new Set(["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "option", "textbox", "combobox", "slider"]);
    return [...document.querySelectorAll("[onclick]")]
      .filter((el) => !native.has(el.tagName))
      .filter((el) => !el.hasAttribute("tabindex"))
      .filter((el) => !interactiveRoles.has((el.getAttribute("role") ?? "").toLowerCase()))
      // Already covered: a focusable ancestor (the click bubbles to a control a
      // keyboard user can reach) or a focusable descendant (the wrapper is just
      // a delegate for it). parentElement, so the element itself is not matched.
      .filter((el) => !el.parentElement?.closest('a[href],button,[tabindex]:not([tabindex="-1"]),[role="button"],[role="link"]'))
      .filter((el) => !el.querySelector('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])'))
      .map((el) => {
        let selector: string;
        if (el.id) {
          selector = `#${CSS.escape(el.id)}`;
        } else {
          const parts: string[] = [];
          for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
            const tagName = e.tagName;
            const parent: Element | null = e.parentElement;
            const siblings = parent ? [...parent.children].filter((c) => c.tagName === tagName) : [];
            const tag = tagName.toLowerCase();
            parts.unshift(siblings.length > 1 ? `${tag}:nth-of-type(${siblings.indexOf(e) + 1})` : tag);
          }
          selector = parts.join(" > ");
        }
        return { html: el.outerHTML, target: [selector] };
      });
  });
  if (nodes.length === 0) return [];
  return [
    {
      id: CLICKABLE_NOT_FOCUSABLE,
      impact: "serious",
      description: "Element has a click handler but no role and no tabindex, so a keyboard user cannot reach or activate it",
      help: "Clickable elements must be reachable by keyboard",
      helpUrl: "https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html",
      tags: ["wcag2a", "wcag211"],
      nodes,
    },
  ];
}

function toFindings(results: AxeViolation[], url: string): Finding[] {
  return results.flatMap((violation) =>
    violation.nodes.map((node) => ({
      severity: impactToSeverity[violation.impact ?? "minor"] ?? "minor",
      category: "accessibility" as const,
      title: violation.help,
      description: violation.description,
      recommendation: `See ${violation.helpUrl} for remediation guidance.`,
      pageUrl: url,
      ruleId: violation.id,
      target: node.target.join(" > "),
      html: node.html.slice(0, 200),
      seenOn: [url],
      wcagTags: violation.tags,
    })),
  );
}

/**
 * Collapse the same defect seen across many states into one finding.
 *
 * Without this, scanning every state turns one nav-bar defect into one finding
 * per page visited, and the issue count measures how far the personas walked
 * rather than how broken the site is.
 */
export function mergeAxeFindings(findings: Finding[]): Finding[] {
  const byDefect = new Map<string, Finding>();

  for (const f of findings) {
    // Keyed on the normalized selector, so a component with a per-render random
    // id (Mantine, Emotion, React useId) is one defect across states rather than
    // a new one each time it renders. See defect-key.ts.
    const key = defectKey(f);
    const existing = byDefect.get(key);

    if (!existing) {
      byDefect.set(key, { ...f, seenOn: [...(f.seenOn ?? [f.pageUrl])] });
      continue;
    }

    for (const url of f.seenOn ?? [f.pageUrl]) {
      if (!existing.seenOn!.includes(url)) existing.seenOn!.push(url);
    }
  }

  return [...byDefect.values()];
}
