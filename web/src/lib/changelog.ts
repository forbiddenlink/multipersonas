/**
 * User-visible changes, newest first. Hand-curated from merged pull requests: dependency
 * bumps, CI changes, and internal refactors are left out. Add an entry by putting one
 * object at the top of the array. `date` is the merge date (ISO, UTC). `pr` links the entry
 * to its pull request on GitHub.
 */
export type ChangelogEntry = {
  date: string;
  text: string;
  pr: number;
};

/**
 * Stable in-page anchor ids, one per entry, in entry order: `pr-<number>`. If a PR number ever
 * appears twice, later occurrences get `-2`, `-3`, ... so ids stay unique and deterministic.
 */
export function changelogIds(entries: ChangelogEntry[]): string[] {
  const seen = new Map<number, number>();
  return entries.map((e) => {
    const n = (seen.get(e.pr) ?? 0) + 1;
    seen.set(e.pr, n);
    return n === 1 ? `pr-${e.pr}` : `pr-${e.pr}-${n}`;
  });
}

export const CHANGELOG_PR_BASE = "https://github.com/forbiddenlink/multipersonas/pull";

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: "2026-12-31",
    text: "Run the same check on a site again and see what changed for each persona since the last run, with links to the step in both replays. Stuck points now link to the step where each persona got stuck.",
    pr: 344,
  },
  {
    date: "2026-12-29",
    text: "Security fix in the command-line tool, version 0.5.1: a .env file in the folder you run it from could make it start another program or route scans through a different proxy. Update if you run it inside projects you did not write. It now reads only four settings from .env and offers to install its browser on first run.",
    pr: 341,
  },
  {
    date: "2026-12-25",
    text: "Grade a site again from its result and see what is fixed, what is new and what is still open. The homepage now shows an example report.",
    pr: 331,
  },
  {
    date: "2026-12-23",
    text: "When a persona submits a malformed finding, it is now told what was wrong so it can correct it, and a recommendation written into the description is recovered instead of losing the finding.",
    pr: 328,
  },
  {
    date: "2026-12-17",
    text: "The new ai-readiness command checks robots.txt, sitemaps, llms.txt, structured data, and server-rendered content.",
    pr: 307,
  },
  {
    date: "2026-12-01",
    text: "run --fail-on-task-regression now fails when its baseline file is missing, instead of passing every run on a typo'd path.",
    pr: 286,
  },
  {
    date: "2026-12-01",
    text: "personaudit now states its real minimum, Node 22.12, and the GitHub Action installs only the CLI instead of the whole workspace.",
    pr: 280,
  },
  {
    date: "2026-12-01",
    text: "The keyboard check no longer reports focus as stuck when it moves through controls inside a same-origin iframe.",
    pr: 279,
  },
  {
    date: "2026-11-29",
    text: "--count and --max-pages reject non-numbers and out-of-range values up front, before any browser or model work starts.",
    pr: 272,
  },
  {
    date: "2026-11-28",
    text: "scan now lists checks that need human review, flags clickable elements you cannot reach by keyboard, and checks that identical links lead to the same place.",
    pr: 269,
  },
  {
    date: "2026-11-28",
    text: "When the --fail-on gate fails, the worst defects are listed first.",
    pr: 268,
  },
  {
    date: "2026-11-15",
    text: "The GitHub Action's pull request comment shows the command to run the same scan yourself.",
    pr: 262,
  },
  {
    date: "2026-11-13",
    text: "In hosts that support MCP Apps, scan_site results open as a panel with severity filters and a button to ask for a fix.",
    pr: 254,
  },
  {
    date: "2026-11-04",
    text: "Four new everyday personas: a comparison shopper, a returning customer on mobile, a skeptical evaluator, and a small-business buyer.",
    pr: 244,
  },
  {
    date: "2026-10-29",
    text: "New ai-agent-visitor persona tests whether an automated visitor, such as a booking or shopping agent, can finish your main task.",
    pr: 227,
  },
  {
    date: "2026-10-29",
    text: "run can now fail CI when a goal a persona used to finish is blocked, using --task-baseline and --fail-on-task-regression.",
    pr: 226,
  },
  {
    date: "2026-10-28",
    text: "New: personaudit mcp runs a local MCP server, so a coding agent can scan a site and check it against your baseline before you review the change. Deterministic, no API key.",
    pr: 223,
  },
  {
    date: "2026-10-28",
    text: "The GitHub Action no longer fails at setup in your repository, and reuses its downloaded dependencies between runs.",
    pr: 225,
  },
  {
    date: "2026-10-28",
    text: "One dead link no longer stops a CLI scan. Same-site links that return an error are listed under Broken links in the report and the pull-request comment, and the rest of the site is still scanned.",
    pr: 222,
  },
  {
    date: "2026-10-15",
    text: "A site with a critical WCAG failure can no longer grade above C, or above B with a serious one. Earlier grades keep the letter they were given. The CI guide now shows a workflow GitHub accepts.",
    pr: 187,
  },
  {
    date: "2026-10-09",
    text: "Fixed duplicate checkouts, and audits that did not finish are no longer claimed as complete.",
    pr: 160,
  },
  {
    date: "2026-10-06",
    text: "The free grade now grades the section of a site you entered, not its parent site.",
    pr: 158,
  },
  {
    date: "2026-10-05",
    text: "Signed-in app: Exhibit letters and serial numbers removed, priority scores show their formula, and persona cards list the full description and all goals.",
    pr: 157,
  },
  {
    date: "2026-10-05",
    text: "Exported reports open with an executive summary that includes changes since the previous scan. Criteria are labeled Fails automated checks, Passes automated checks, or Needs manual review.",
    pr: 156,
  },
  {
    date: "2026-10-05",
    text: "The free grade explains every WCAG axe rule in plain language.",
    pr: 155,
  },
  {
    date: "2026-10-05",
    text: "The free grade asks you to tick the human-check box instead of reporting a failed check.",
    pr: 153,
  },
  {
    date: "2026-10-05",
    text: "Scheduled scans email their result.",
    pr: 152,
  },
  {
    date: "2026-10-04",
    text: "The plan's project limit is now enforced in the database.",
    pr: 147,
  },
  {
    date: "2026-10-04",
    text: "Email confirmation links verify on personaudit.com.",
    pr: 146,
  },
  {
    date: "2026-10-04",
    text: "Paid runs link to the saved run and report, and a Retest button re-runs an audit. Dashboard runs can be attached to a project.",
    pr: 143,
  },
  {
    date: "2026-10-04",
    text: "A first-run checklist on the Free dashboard: grade, save as a project, re-grade.",
    pr: 142,
  },
  {
    date: "2026-10-04",
    text: "Clearer messaging for agencies and freelancers.",
    pr: 141,
  },
  {
    date: "2026-10-04",
    text: "The grade result lists the first three rules to fix, states what automated checks cover, and offers to save and re-grade.",
    pr: 140,
  },
  {
    date: "2026-10-04",
    text: "Free plan copy corrected, and dead ends removed.",
    pr: 138,
  },
  {
    date: "2026-10-04",
    text: "GitHub sign-in appears only when it works.",
    pr: 137,
  },
  {
    date: "2026-10-04",
    text: "The CLI ships as personaudit, with GitHub Action outputs and a security policy.",
    pr: 136,
  },
  {
    date: "2026-10-04",
    text: "Free projects include a free grade with history.",
    pr: 135,
  },
  {
    date: "2026-10-04",
    text: "Each finding in a grade shows the located element, with its selector and HTML.",
    pr: 134,
  },
  {
    date: "2026-10-04",
    text: "The pricing page compares plans side by side.",
    pr: 133,
  },
  {
    date: "2026-10-04",
    text: "Grade result page: proper headings, completion announced to screen readers, share links, and progress that reflects the real job state.",
    pr: 131,
  },
  {
    date: "2026-10-04",
    text: "Grades score only WCAG A and AA findings, so clean pages stop receiving a D.",
    pr: 127,
  },
  {
    date: "2026-10-02",
    text: "New visual design for the site and app.",
    pr: 121,
  },
  {
    date: "2026-10-01",
    text: "Design and QA pass across mobile layouts, the grade report, and print.",
    pr: 119,
  },
  {
    date: "2026-09-28",
    text: "Audit recovery keeps a queued grade after a session refresh, and cached results no longer carry over between accounts.",
    pr: 116,
  },
  {
    date: "2026-09-27",
    text: "Persona replay and state-flow trail redesigned.",
    pr: 110,
  },
  {
    date: "2026-09-26",
    text: "Removed the open-ended refund promise on founding access.",
    pr: 107,
  },
  {
    date: "2026-09-26",
    text: "First version of the evidence dossier design and a full product walkthrough.",
    pr: 106,
  },
];
