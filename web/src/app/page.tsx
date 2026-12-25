/* Concept brief: the inspected window (2026-11-12). Materials and tokens: components/home/home.css */
import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { Wordmark } from "@/components/forensic/wordmark";
import { GradeForm } from "@/components/grade-form";
import { FocusGradeLink } from "@/components/focus-grade-link";
import { MobileNav } from "@/components/mobile-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { PersonaLineup } from "@/components/dossier/persona-lineup";
import { ReportPreview } from "@/components/home/report-preview";
import "@/components/home/home.css";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

const BTN_LINK = "pa-btn";

// Same destinations as the marketing header. Sign-in and the theme toggle on a phone live
// in the menu.
const HOME_NAV = [
  { href: "/for-agencies", label: "Agencies" },
  { href: "/pricing", label: "Pricing" },
  { href: "/docs", label: "CLI docs" },
  { href: "/guides", label: "Guides" },
] as const;

const NAV_LINK =
  "min-h-11 items-center rounded-sm px-1.5 py-2 lg:px-2.5 text-[0.9375rem] font-medium text-foreground hover:text-primary";

export default function Home() {
  return (
    <div className="pa-home flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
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
            <span className="hidden sm:inline-flex">
              <ThemeToggle />
            </span>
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

        <section aria-labelledby="sample-preview-heading" className="frame mt-10 pb-14 sm:mt-14 sm:pb-20">
          <h2 id="sample-preview-heading" className="pa-h mb-5 text-3xl sm:text-4xl">See what a report gives you</h2>
          <ReportPreview />
        </section>

        <section aria-labelledby="runs" className="frame pb-14 sm:pb-20">
          <div className="mb-6 grid gap-x-14 gap-y-3 md:grid-cols-2">
            <h2 id="runs" className="pa-h text-3xl sm:text-4xl">See where an AI visitor stops</h2>
            <div>
              <p className="max-w-lg leading-relaxed">
                Paid plans let you choose a task, try it with multiple AI visitors, and review their screenshots and observations.
              </p>
              <Link href="/method#persona-demo" className="text-link inline-flex min-h-11 items-center font-semibold">Explore a recorded example</Link>
            </div>
          </div>
          <PersonaLineup showGrade={false} />
        </section>

        <section aria-labelledby="behind" className="frame pb-16 sm:pb-20">
          <div className="grid gap-x-14 gap-y-3 border-t-[3px] border-foreground pt-8 md:grid-cols-2">
            <h2 id="behind" className="pa-h text-3xl sm:text-4xl">Scan signed-in pages with the CLI</h2>
            <div className="min-w-0">
              <p className="max-w-lg leading-relaxed">
                Save a browser session on your machine, scan locally, and use a baseline to fail CI when a new accessibility defect appears.
              </p>
              <pre className="mt-4 whitespace-pre-wrap bg-foreground px-4 py-3 font-mono text-sm text-background"><code>npx personaudit scan https://your-site.com</code></pre>
              <Link href="/docs" className="text-link inline-flex min-h-11 items-center font-semibold">Open the CLI guide</Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
