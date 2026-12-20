/* Concept brief: the inspected window (2026-11-12). Materials and tokens: components/home/home.css */
import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { Wordmark } from "@/components/forensic/wordmark";
import { GradeForm } from "@/components/grade-form";
import { FocusGradeLink } from "@/components/focus-grade-link";
import { MobileNav } from "@/components/mobile-nav";
import "@/components/home/home.css";
import { SAMPLE_TARGET, SAMPLE_VERDICTS } from "@/lib/sample-evidence";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

const BTN_LINK = "pa-btn";

// Same destinations as the marketing header. The home stays on paper in either theme
// (report-paper-surface), so it does not carry the theme toggle: a control that
// restyles nothing on this page would look broken. Sign-in on a phone lives in the menu.
const HOME_NAV = [
  { href: "/for-agencies", label: "Agencies" },
  { href: "/pricing", label: "Pricing" },
  { href: "/docs", label: "CLI docs" },
  { href: "/guides", label: "Guides" },
] as const;

const NAV_LINK =
  "min-h-11 items-center rounded-sm px-2.5 py-2 text-[0.9375rem] font-medium text-foreground hover:text-primary";

export default function Home() {
  return (
    <div className="pa-home report-paper-surface flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
      {/* ── 1. Nav: same destinations as the rest of the site, one filled button. ── */}
      <header className="pa-nav">
        <div className="frame flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
          <Link href="/" className="rounded-sm text-foreground">
            <Wordmark className="text-lg" />
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {HOME_NAV.map((item) => (
              <Link key={item.href} href={item.href} className={`${NAV_LINK} inline-flex`}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/auth/login" className={`${NAV_LINK} hidden md:inline-flex`}>
              Sign in
            </Link>
            <FocusGradeLink className={`${BTN_LINK} pa-btn-sm`}>Grade my site</FocusGradeLink>
            <MobileNav items={HOME_NAV} showSignIn />
          </div>
        </div>
      </header>

      <main id="main" className="exhibits flex-1">
        <section id="scan" aria-labelledby="hero-heading" className="scroll-mt-4">
          <div className="frame break-words pt-6 sm:pt-10">
            <div className="pa-hero-top">
              <div className="min-w-0">
                {/* LCP element: plain text, no animation. */}
                <h1 id="hero-heading" className="pa-hero-h">
                  Get a free accessibility grade for your site.
                </h1>
                <p className="mt-3 max-w-[40rem] text-base leading-relaxed sm:mt-4 sm:text-lg">
                  Paste a URL. We check up to 10 public pages with axe-core and give you a letter
                  grade, every failing check, and how to fix it. No signup.
                </p>
              </div>
              <div className="pa-hero-form">
                <GradeForm />
                <p className="mt-3 text-base leading-relaxed text-muted-foreground">
                  A free grade can include one built-in AI visitor when available.{" "}
                  <Link href="/pricing" className="text-link">Compare plans</Link>.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="sample-preview-heading" className="frame mt-10 pb-12 sm:mt-14 sm:pb-16">
          <div className="border-y-2 border-foreground py-6 sm:py-8">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-start lg:gap-14">
              <div>
                <h2 id="sample-preview-heading" className="pa-h text-3xl sm:text-4xl">See what a report gives you</h2>
                <p className="mt-3 max-w-sm text-muted-foreground">
                  Find the affected control, the rule it failed, and what to change.
                </p>
                <Link href="/sample-report" className="text-link inline-flex min-h-11 items-center font-semibold">
                  Read the sample report
                </Link>
              </div>
              <div className="min-w-0 border border-border p-4 sm:p-6">
                <p className="text-sm font-medium">{SAMPLE_TARGET.host} · local CLI sample</p>
                <p className="mt-3 font-semibold">Inventory sort control needs a name</p>
                <p className="mt-1 break-words font-mono text-sm text-muted-foreground">
                  Critical · {SAMPLE_VERDICTS[1].ruleId} · WCAG {SAMPLE_VERDICTS[1].wcag}
                </p>
                <p className="mt-3 max-w-prose text-sm leading-relaxed">
                  Give the select a visible label so a screen reader can tell shoppers what it sorts.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section aria-label="More ways to test" className="frame grid gap-8 pb-16 md:grid-cols-2 md:gap-14">
          <div className="min-w-0">
            <h2 id="behind" className="pa-h text-3xl">Scan signed-in pages with the CLI</h2>
            <p className="mt-3 max-w-md leading-relaxed">
              Save a browser session on your machine, scan locally, and use a baseline to fail CI when a new accessibility defect appears.
            </p>
            <Link href="/docs" className="text-link inline-flex min-h-11 items-center font-semibold">Open the CLI guide</Link>
          </div>
          <div className="min-w-0">
            <h2 id="runs" className="pa-h text-3xl">See where an AI visitor stops</h2>
            <p className="mt-3 max-w-md leading-relaxed">
              Paid plans let you choose a task, try it with multiple AI visitors, and review their screenshots and observations.
            </p>
            <Link href="/method#persona-demo" className="text-link inline-flex min-h-11 items-center font-semibold">Explore a recorded example</Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
