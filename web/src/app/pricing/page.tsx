import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { GradeForm } from "@/components/grade-form";
import { BatesSerial, ExhibitHead } from "@/components/dossier/exhibit-head";
import { ResponsiveDisclosure } from "@/components/dossier/responsive-disclosure";
import { WcagCitation } from "@/components/forensic/wcag-citation";
import { buttonVariants } from "@/components/ui/button";
import { JsonLd, faqSchema } from "@/components/json-ld";
import { StartSoloPlanButton } from "@/components/start-solo-plan-button";
import { UnlockFoundingAccessButton } from "@/components/unlock-founding-access-button";
import { isFoundingCheckoutOpen, isSoloCheckoutOpen } from "@/lib/founding-checkout";
import { PROJECT_LIMITS } from "@/lib/entitlements";
import {
  CALLER_DAILY_CALL_CAP,
  TRIAL_CALLER_DAILY_CALL_CAP,
  personasPerDay,
} from "@/lib/limits";
import { PLANS, trialPeriodDays } from "@/lib/plans";

// The title and description must not advertise a price the visible page says is not buyable yet.
export function generateMetadata(): Metadata {
  const soloOpen = isSoloCheckoutOpen();
  return {
    alternates: { canonical: "/pricing" },
    title: soloOpen
      ? `Pricing: free grade, plans from $${PLANS.solo.monthlyUsd}`
      : "Pricing: free grade and CLI, paid plans not open yet",
    description: soloOpen
      ? `Grade any public site free, with no account. Plans from $${PLANS.solo.monthlyUsd}/month add scan history, scheduled re-scans, and AI visitors that try a task. The CLI and CI accessibility gate are free forever. Agency founding access adds white-label reports.`
      : "Grade any public site free, with no account. The CLI and CI accessibility gate are free forever. Paid plans with AI visitor runs are not open for purchase yet.",
  };
}

const PRIMARY_CTA = buttonVariants({ size: "lg", className: "w-full sm:w-auto" });
const OUTLINE_CTA = buttonVariants({ variant: "outline", size: "lg", className: "w-full border-foreground sm:w-auto" });

type Tier = {
  id: "free" | "solo" | "agency";
  name: string;
  price: string;
  cadence: string;
  who: string;
  features: string[];
  /** Stated plainly next to the price, because the gap is the reason to trust the rest. */
  limits: string;
};

const TIERS: Tier[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    cadence: "forever",
    who: "Anyone who wants the evidence and will run it themselves.",
    features: [
      "The CLI, keyless: scans need no API key",
      "Behind-login crawls on your own machine, session never uploaded",
      "axe-core verdict at every state reached",
      "CI gate: baseline today's backlog, fail only on new defects",
      "Markdown report from every CLI run",
      "Hosted grade on up to 10 public pages, no signup",
      `${PROJECT_LIMITS.free} hosted project`,
    ],
    limits: "A free grade can include one built-in AI visitor when available. Solo adds custom task runs, scheduled scans, and evidence exports.",
  },
  {
    id: "solo",
    name: "Solo",
    price: `$${PLANS.solo.monthlyUsd}`,
    cadence: "per month",
    who: "One developer or freelancer who wants to see where visitors get stuck on a handful of sites.",
    features: [
      "Everything in Free",
      "Persona runs on public flows: who reached the goal, where the rest stalled, with the screenshot and their words",
      `${PROJECT_LIMITS.pro} hosted projects with scan history`,
      "Scheduled re-scans on a cron, not a button you remember",
      "Compare retests: new, cleared, and still-open findings",
      "Exportable evidence report: axe-core findings, plus persona results labeled as opinion",
    ],
    limits: "Reports carry the Personaudit header, not your own. Hosted persona runs cover public pages and do not log in.",
  },
  {
    id: "agency",
    name: "Agency founding",
    price: `$${PLANS.founding.monthlyUsd}`,
    cadence: "per month",
    who: "Agencies shipping many client sites under ADA and EAA pressure.",
    features: [
      "Everything in Solo",
      "Unlimited client projects",
      "White-label reports under your agency name",
      "Founding price locked for as long as you stay",
      "Cancel any time from the billing portal",
    ],
    limits: "Hosted behind-login scanning is not built yet. It is what this funds.",
  },
];

/** "yes" = included today, "no" = not on this plan, "roadmap" = not built on any plan yet. */
type Availability = "yes" | "no" | "roadmap" | string;

/**
 * One row per capability, one column per plan, so a buyer can scan across instead of
 * reading three lists. Every cell must match an enforced gate in lib/entitlements.ts
 * (project caps, persona + schedule gate, report branding). A plan cell that says "yes"
 * with no gate behind it is the same defect as a gate the page does not mention.
 */
const CAPABILITY_LEDGER: { capability: string; note?: string; plans: Record<Tier["id"], Availability> }[] = [
  { capability: "Built-in AI visitor with the free grade", note: "One visitor when available", plans: { free: "yes", solo: "yes", agency: "yes" } },
  { capability: "Custom persona runs", note: "Public flows, hosted. Task success and stuck moments, labeled AI opinion", plans: { free: "no", solo: "yes", agency: "yes" } },
  { capability: "Public-page axe-core grade", note: "Hosted, no signup", plans: { free: "yes", solo: "yes", agency: "yes" } },
  { capability: "Behind-login axe-core scan", note: "CLI only; the session stays on your machine", plans: { free: "yes", solo: "yes", agency: "yes" } },
  { capability: "CI gate on new defects only", note: "Baseline + fail-on, keyless", plans: { free: "yes", solo: "yes", agency: "yes" } },
  { capability: "CI gate on persona goals", note: "CLI run with your own Anthropic key; fails when a goal reached in the baseline is now blocked", plans: { free: "yes", solo: "yes", agency: "yes" } },
  {
    capability: "Hosted projects",
    plans: {
      free: String(PROJECT_LIMITS.free),
      solo: String(PROJECT_LIMITS.pro),
      agency: PROJECT_LIMITS.team === null ? "Unlimited" : String(PROJECT_LIMITS.team),
    },
  },
  { capability: "Scheduled re-scans", plans: { free: "no", solo: "yes", agency: "yes" } },
  { capability: "White-label evidence report", plans: { free: "no", solo: "no", agency: "yes" } },
  { capability: "Hosted behind-login scan", note: "Not built. Agency founding funds it.", plans: { free: "roadmap", solo: "roadmap", agency: "roadmap" } },
];

function AvailabilityCell({ value }: { value: Availability }) {
  if (value === "yes") {
    return (
      <>
        <span aria-hidden="true">&#10003;</span>
        <span className="sr-only">Included</span>
      </>
    );
  }
  if (value === "no") {
    return (
      <>
        <span aria-hidden="true" className="inline-block h-0.5 w-3 bg-muted-foreground align-middle" />
        <span className="sr-only">Not included</span>
      </>
    );
  }
  if (value === "roadmap") return <span className="text-[var(--redline)]">Roadmap</span>;
  return <span className="tabular-nums">{value}</span>;
}

const PRICING_FAQS = [
  {
    question: "What does a persona run give me?",
    answer:
      "You pick a goal, such as finding pricing or buying as a guest. Each persona browses your site toward it and reports whether it got there. For a persona that stalls, you get the screenshot at that step and its own words about what confused it. That is an AI's account, labeled as opinion. It catches common friction, not every view a real customer would have. Hosted runs cover public pages and are on Solo and up.",
  },
  {
    question: "Can I trust what a persona says about getting stuck?",
    answer:
      "We tested it before building on it. On two sites with known answers (a self-hosted Metabase and the SauceDemo store), personas never reported success on a goal that was impossible (0 of 10) and matched the truth on 18 of 20 goals. The two misses were a persona giving up on a goal it could have reached. It is a small test, with each goal run once, and the method and results are in experiments/task-success-validity in the open-source repo.",
  },
  {
    question: "Is the CLI really free?",
    answer:
      "Yes, and it is the part that does the scanning. scan runs axe-core with no API key and no account, including behind a login using a session saved on your own machine. Paying is for the hosted workspace around it: persona runs, history, schedules, and the exported report.",
  },
  {
    question: "Do you scan behind a login on your servers?",
    answer:
      "No. Behind-login scanning runs in the CLI on your machine, so a client password never leaves your laptop. Hosted behind-login is not built. Agency founding access is what funds it, and you can cancel any time from the billing portal.",
  },
  {
    question: "Is there a daily limit on persona runs?",
    answer: `Yes. A paid account can run up to ${personasPerDay(CALLER_DAILY_CALL_CAP)} personas a day, and an account on a free trial up to ${personasPerDay(TRIAL_CALLER_DAILY_CALL_CAP)}. The count resets at midnight UTC. Accessibility scans and grades do not use it.`,
  },
  {
    question: "What happens when the trial ends?",
    answer:
      "The card you entered is charged for the first month. Cancel any time before then from Settings and you are not billed. Your CLI keeps working either way, because it never depended on the subscription.",
  },
  {
    question: "What counts as a project?",
    answer:
      "One site under audit, with its scans, baseline, and history over time. Free includes one so the workspace is genuinely try-able; Solo includes five; agency founding is unlimited.",
  },
  {
    question: "Does a persona decide whether my site is accessible?",
    answer:
      "Never. Only axe-core produces accessibility findings, and it is deterministic and citable. Personas report where a goal stalled, in their own words, as labeled opinion. They do not find accessibility defects better than a plain scan. We do not simulate disabled users, and nothing here replaces testing with them.",
  },
  {
    question: "How is this different from WAVE, Lighthouse CI, or pa11y-ci?",
    answer:
      "Those are free and worth using. The difference we aim at is what happens after the first run. Framework-generated element ids change on every build, so a CI gate that identifies a defect by its raw selector can get noisy on real codebases. Personaudit keys each defect to a render-stable id, so the same broken component reads as the same finding across builds. We have not benchmarked every free tool on this, so test yours against a churning build.",
  },
  {
    question: "Why would I pay $199 a month instead of an enterprise platform?",
    answer:
      "Enterprise accessibility platforms (the Deque axe, Siteimprove, Level Access, Evinced class) are generally sold by quote, and we have not verified their current prices. Two we did check, as of Oct 2026: Pope Tech lists Free (25 pages), Team at $25/month, Business Plus at $225/month (which includes scanning behind a login), and Professional at $400/month. Silktide is quote-only with a 12-month minimum. Agency founding access is a $199 monthly price with no sales call, built for a shop running client sites. Pope Tech's Business Plus is the closest comparison; read its pricing page before you decide.",
  },
] as const;

export default function PricingPage() {
  const soloOpen = isSoloCheckoutOpen();
  const foundingOpen = isFoundingCheckoutOpen();
  const openFor: Record<Tier["id"], boolean> = { free: true, solo: soloOpen, agency: foundingOpen };
  const trialDays = trialPeriodDays();

  return (
    <div className="flex min-h-dvh flex-col pb-[env(safe-area-inset-bottom)]">
      <JsonLd data={faqSchema(PRICING_FAQS)} />
      <SiteHeader />

      <main id="main" className="exhibits flex-1">
        {/* ── Hero ── */}
        <section className="section-y-sm border-b border-border">
          <div className="frame">
            <div className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-16">
              <div className="min-w-0">
                <h1 className="display max-w-2xl text-[clamp(2.2rem,4.6vw,3.5rem)] leading-[1.05]">
                  Grade a site free. Pay to{" "}
                  <span className="mark-sweep">keep checking it.</span>
                </h1>
                <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
                  Grade any public site with no account. The CLI is free too, and it scans behind a
                  login on your own machine. Both run axe-core, the open-source accessibility engine
                  Google Lighthouse also uses. Paid plans add scan history, scheduled re-scans, AI
                  visitors that try a task and show you where they stall, and reports a client can
                  read.
                </p>
                <Link href="/grade" className={`${PRIMARY_CTA} mt-8`}>
                  Grade a site free
                </Link>
              </div>
              <nav aria-label="Plans at a glance" className="sheet min-w-0 p-6">
                <p className="label-mono">Plans at a glance</p>
                <ul className="mt-4 divide-y divide-border border-y border-border">
                  {TIERS.map((tier) => (
                    <li key={tier.id}>
                      <a
                        href={`#${tier.id}`}
                        className="flex items-baseline justify-between gap-4 rounded-sm py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                      >
                        <span className="font-semibold">{tier.name}</span>
                        <span className="font-mono text-sm tabular-nums">
                          {tier.price}
                          <span className="ml-1 text-muted-foreground">{tier.cadence}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-right">
                  <BatesSerial n="0003" />
                </p>
              </nav>
            </div>
          </div>
        </section>

        {/* ── Three tiers as a ledger, not identical rounded cards ── */}
        <section aria-labelledby="tiers-heading" className="section-y">
          <div className="frame">
            <ExhibitHead label="Plans" />
            <h2 id="tiers-heading" className="sr-only">
              Plans
            </h2>
            <ol className="mt-0">
              {TIERS.map((tier) => (
                <li
                  key={tier.id}
                  id={tier.id}
                  className="grid scroll-mt-20 gap-6 border-b border-border py-9 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-10"
                >
                  <div className="min-w-0">
                    <p className="label-mono">{tier.name}</p>
                    <p className="display mt-2 text-[1.9rem] leading-none">
                      {tier.price}
                      <span className="ml-1.5 text-sm font-sans font-normal text-muted-foreground">
                        {tier.cadence}
                      </span>
                    </p>
                    {tier.id !== "free" && !openFor[tier.id] ? (
                      <p className="redline-note mt-3">
                        Not open yet. This is the launch price.
                      </p>
                    ) : null}

                    <div className="mt-5">
                      {tier.id === "free" ? (
                        <Link href="/grade" className={OUTLINE_CTA}>
                          Grade a site free
                        </Link>
                      ) : null}
                      {tier.id === "solo" ? (
                        soloOpen ? (
                          <StartSoloPlanButton className={PRIMARY_CTA} />
                        ) : (
                          <Link href="/for-agencies#early-access" className={OUTLINE_CTA}>
                            Request Solo access
                          </Link>
                        )
                      ) : null}
                      {tier.id === "agency" ? (
                        foundingOpen ? (
                          <UnlockFoundingAccessButton className={PRIMARY_CTA} label="Join founding access" />
                        ) : (
                          <Link href="/for-agencies#early-access" className={PRIMARY_CTA}>
                            Request founding access
                          </Link>
                        )
                      ) : null}
                    </div>

                    {tier.id !== "free" && openFor[tier.id] && trialDays > 0 ? (
                      <p className="mt-4 max-w-[14rem] text-sm leading-relaxed text-foreground">
                        Your first subscription starts with a {trialDays}-day free trial. We take a card up
                        front. Cancel from Settings before the trial ends and you are not charged.
                      </p>
                    ) : null}
                  </div>

                  <div className="min-w-0">
                    <p className="max-w-md leading-relaxed text-muted-foreground">{tier.who}</p>
                    <ResponsiveDisclosure summary={`What is included in ${tier.name}`} className="mt-5">
                      <ul className="grid gap-2 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-2">
                        {tier.features.map((feature) => (
                          <li key={feature} className="flex min-w-0 gap-2 text-sm leading-relaxed">
                            <span aria-hidden="true" className="mt-0.5 text-muted-foreground">
                              +
                            </span>
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </ResponsiveDisclosure>
                    <p className="mt-5 border-t border-border pt-4 text-sm leading-relaxed text-muted-foreground">
                      {tier.limits}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ── What runs today vs the roadmap, in the open ── */}
        <section aria-labelledby="capability-heading" className="border-y border-border bg-card section-y">
          <div className="frame">
            <ExhibitHead label="Compare plans" className="mb-8" />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-end">
              <h2 id="capability-heading" className="display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-[1.08]">
                Every plan, side by side.
              </h2>
              <p className="max-w-xl text-[1.0625rem] leading-relaxed text-muted-foreground lg:justify-self-end">
                One row per capability, one column per plan. The one gap is named plainly:
                hosted behind-login scanning does not exist yet on any plan.
              </p>
            </div>

            <div
      tabIndex={0}
      role="region"
      aria-label="Plan comparison table"
      className="relative mt-10 min-w-0 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
    >
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">What each plan includes today, and what is still the roadmap</caption>
                <thead>
                  <tr className="border-b-2 border-foreground">
                    <th scope="col" className="py-2 pr-4 text-[13px] font-normal text-muted-foreground">
                      Capability
                    </th>
                    {TIERS.map((tier) => (
                      <th
                        key={tier.id}
                        scope="col"
                        className="w-[5rem] px-1 py-2 text-center align-bottom text-[13px] font-normal text-muted-foreground sm:w-[18%] sm:px-2"
                      >
                        {tier.name}
                        <span className="mt-0.5 block font-sans text-xs normal-case tracking-normal">
                          {tier.price} {tier.cadence}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {CAPABILITY_LEDGER.map((row) => (
                    <tr key={row.capability} className="border-b border-border">
                      <th scope="row" className="py-3 pr-4 font-normal">
                        {row.capability}
                        {row.note ? (
                          <span className="mt-0.5 block text-xs text-muted-foreground">{row.note}</span>
                        ) : null}
                      </th>
                      {TIERS.map((tier) => (
                        <td key={tier.id} className="px-1 py-3 text-center text-[13px] sm:px-2">
                          <AvailabilityCell value={row.plans[tier.id]} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* ── Why $199 beats an enterprise contract, and why free tools aren't enough ── */}
        <section aria-labelledby="anchor-heading" className="section-y">
          <div className="frame">
          <ExhibitHead label="Alternatives" />
          <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
            <div>
              <h2 id="anchor-heading" className="display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-[1.08]">
                Cheaper than enterprise. Steadier than free.
              </h2>
              <p className="mt-5 max-w-md leading-relaxed text-muted-foreground">
                Enterprise accessibility platforms in the class of Deque axe, Siteimprove, Level Access,
                and Evinced are generally sold by quote; we have not verified their current prices.
                Two we did check:
              </p>
              <table className="mt-6 w-full max-w-lg border-collapse text-left text-sm">
                <caption className="mb-3 text-left text-sm leading-relaxed text-muted-foreground">
                  As of Oct 2026, from each vendor&apos;s pricing page; plans change, so check the source.
                </caption>
                <thead>
                  <tr className="border-b-2 border-foreground">
                    <th scope="col" className="py-2 pr-4 text-[13px] font-normal text-muted-foreground">Vendor</th>
                    <th scope="col" className="py-2 text-[13px] font-normal text-muted-foreground">Listed pricing</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-border align-top">
                    <th scope="row" className="py-3 pr-4 font-normal">
                      <a href="https://pope.tech/pricing" target="_blank" rel="noopener noreferrer" className="text-link">
                        Pope Tech
                      </a>
                    </th>
                    <td className="py-3 leading-relaxed text-muted-foreground">
                      Free (25 pages), Team at $25/month, Business Plus at $225/month (includes
                      scanning behind a login), and Professional at $400/month.
                    </td>
                  </tr>
                  <tr className="border-b border-border align-top">
                    <th scope="row" className="py-3 pr-4 font-normal">
                      <a href="https://silktide.com/pricing/" target="_blank" rel="noopener noreferrer" className="text-link">
                        Silktide
                      </a>
                    </th>
                    <td className="py-3 leading-relaxed text-muted-foreground">
                      Quote-only with a 12-month minimum.
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
                Agency founding access is $199 a month, no sales call.
              </p>
            </div>
            <div className="sheet min-w-0 self-start p-6 sm:p-8">
              <p className="label-mono">Free tools, and where they stop</p>
              <p className="mt-3 max-w-md font-serif text-[1.0625rem] leading-relaxed">
                WAVE, Lighthouse CI, and pa11y-ci are free and worth running. Personaudit keys each
                defect to a render-stable id, so a framework that
                regenerates element ids on every build does not make the baseline noisy. We have
                not benchmarked every free tool on this, so test yours against a churning build.
              </p>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Personaudit&apos;s baseline survives that churn: the same broken component reads
                as the same finding across builds, cited to{" "}
                <WcagCitation code="4.1.2" />, not a rotating DOM id.
              </p>
            </div>
          </div>
          </div>
        </section>

        {/* ── FAQ ── */}
        <section aria-labelledby="faq-heading" className="border-t border-border bg-card section-y">
          <div className="frame-narrow">
            <h2 id="faq-heading" className="display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-[1.08]">
              Plan questions
            </h2>
            <div className="mt-10 border-t border-border">
              {PRICING_FAQS.map((faq) => (
                <details key={faq.question} className="group border-b border-border py-4 sm:py-6">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-sm font-medium [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]">
                    <span>{faq.question}</span>
                    <span aria-hidden="true" className="mt-0.5 shrink-0 font-mono text-muted-foreground">
                      <span className="group-open:hidden">+</span>
                      <span className="hidden group-open:inline">−</span>
                    </span>
                  </summary>
                  <p className="mt-2.5 leading-relaxed text-muted-foreground">{faq.answer}</p>
                </details>
              ))}
            </div>

            <p className="mt-8 text-sm leading-relaxed text-muted-foreground">
              Reading the CLI docs first is the sane order:{" "}
              <Link href="/docs" className="text-link">
                install and first scan
              </Link>
              . Shipping client sites?{" "}
              <Link href="/for-agencies" className="text-link">
                See the agency workspace
              </Link>
              .
            </p>
          </div>
        </section>

        {/* ── Try before you decide: the free grade, same form as the home page. ── */}
        <section aria-labelledby="try-heading" className="border-t border-border section-y">
          <div className="frame">
            <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
              <h2 id="try-heading" className="display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-[1.08]">
                Grade one of your client sites first.
              </h2>
              <div className="min-w-0">
                <GradeForm />
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
