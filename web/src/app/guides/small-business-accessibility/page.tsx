import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "@/components/marketing-shell";
import { JsonLd, articleSchema } from "@/components/json-ld";
import { ContentArticle } from "@/components/dossier/content-article";

const TITLE = "I graded 137 local business websites for accessibility";
const DESCRIPTION =
  "Automated accessibility checks on 640 pages from 137 local business sites in 10 US cities: what failed, how often, and what to fix first.";

export const metadata: Metadata = {
  alternates: { canonical: "/guides/small-business-accessibility" },
  title: TITLE,
  description: DESCRIPTION,
};

// Totals from one run on 2026-12-26. Sites are never named, here or in the repository.
const SITES = 137;

const PROBLEMS = [
  { label: "Text too faint against its background", sites: 100 },
  { label: "Links with no readable name", sites: 75 },
  { label: "Images with no text alternative", sites: 33 },
  { label: "Embedded frames (maps, videos, forms) with no title", sites: 31 },
  { label: "Links marked only by color", sites: 19 },
  { label: "Pinch-to-zoom limited or turned off", sites: 14 },
] as const;

const GRADES = [
  { grade: "A", sites: 13 },
  { grade: "B", sites: 37 },
  { grade: "C", sites: 44 },
  { grade: "D", sites: 25 },
  { grade: "F", sites: 18 },
] as const;

// The prose styles treat every th as a column header (bold, no wrap); row labels need to wrap on phones.
const ROW_LABEL =
  "whitespace-normal! border-b! border-border! text-[0.9375rem]! font-normal! text-foreground!";

const share = (sites: number): string => `${Math.round((100 * sites) / SITES)}%`;

export default function SmallBusinessAccessibilityPage() {
  return (
    <MarketingShell narrow={false}>
      <JsonLd
        data={articleSchema({
          headline: TITLE,
          description: DESCRIPTION,
          path: "/guides/small-business-accessibility",
          datePublished: "2026-12-26",
          dateModified: "2026-12-26",
        })}
      />
      <ContentArticle
        tryIt={{
          title: "Check your own site",
          body: "The same automated checks, with a letter grade. Free, no signup.",
          href: "/grade",
          label: "Grade a site free",
        }}
        eyebrow="Field guide · data"
        title={TITLE}
        mark="137 local business websites"
        dek="Three problems accounted for 83% of the failing elements: faint text, links with no name, and images with no text alternative."
        lastReviewed="26 December 2026"
        toc={[
          { id: "problems", label: "What broke" },
          { id: "fix-first", label: "What to fix first" },
          { id: "grades", label: "Grades" },
          { id: "method", label: "How I did it" },
        ]}
      >
        <p>
          I pulled a random sample of restaurants, shops, dentists, law offices and other local
          businesses in 10 US cities. Then I ran an automated accessibility check on up to five
          pages of each, 640 pages in all.
        </p>
        <p>
          <strong>124 of the 137 sites (91%) had at least one WCAG A or AA failure.</strong> The
          median site had 22 failing elements. The automated checks found no failures on 13 sites.
        </p>

        <h2 id="problems">What broke</h2>
        <table>
          <caption className="sr-only">Most common failures, by number and share of the 137 sites</caption>
          <thead>
            <tr>
              <th scope="col">Problem</th>
              <th scope="col">Sites</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {PROBLEMS.map((p) => (
              <tr key={p.label}>
                <th scope="row" className={ROW_LABEL}>{p.label}</th>
                <td>{p.sites}</td>
                <td>{share(p.sites)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          For 47 of the 124 failing sites, the top three were the only failures the checks found.
        </p>

        <h2 id="fix-first">What to fix first</h2>
        <ul>
          <li>
            <strong>Faint text.</strong> Darken it to a 4.5:1 contrast ratio, or 3:1 for large
            text. Often that&apos;s one color in the theme.
          </li>
          <li>
            <strong>Unnamed links.</strong> Often a photo, product picture, logo or social icon
            that is a link with no text. A screen reader user can&apos;t tell where it goes. Add a
            label such as &ldquo;Instagram&rdquo; or &ldquo;Lunch menu&rdquo;.
          </li>
          <li>
            <strong>Missing image text.</strong> Describe what the image tells people. If
            it&apos;s a photo of the menu, put the menu on the page as text.
          </li>
        </ul>

        <h2 id="grades">Grades</h2>
        <table>
          <caption className="sr-only">Number of sites at each letter grade</caption>
          <thead>
            <tr>
              <th scope="col">Grade</th>
              <th scope="col">Sites</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {GRADES.map((g) => (
              <tr key={g.grade}>
                <th scope="row" className={ROW_LABEL}>{g.grade}</th>
                <td>{g.sites}</td>
                <td>{share(g.sites)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          The grade holds a site with any critical failure to a C at best, and any serious one to
          a B.
        </p>

        <h2 id="method">How I did it, and what this can&apos;t tell you</h2>
        <ul>
          <li>
            The sites came from OpenStreetMap: local businesses with a website and no brand tag,
            20 drawn at random per city. The cities were Albuquerque, Boise, Chattanooga, Columbus,
            Des Moines, Omaha, Raleigh, Spokane, Tucson and Tulsa.
          </li>
          <li>
            Of the 200 drawn, 38 wouldn&apos;t load for the scanner and 5 ask crawlers to stay
            out, so I skipped them. I removed 20 more by hand: 14 chains or larger companies, and 6
            sites that were broken, suspended or taken over by spam.
          </li>
          <li>
            These numbers describe these 137 sites. They aren&apos;t an estimate for every small
            business.
          </li>
          <li>
            The checks are axe-core&apos;s, run by Personaudit, the tool I built. Automated checks
            find only some accessibility problems, so the 13 sites with no failures aren&apos;t
            proven accessible. Nobody tested these sites by hand or with a screen reader.
          </li>
          <li>I&apos;m not naming any site.</li>
        </ul>
        <p>
          To run the same check from a terminal, use{" "}
          <code>npx personaudit grade https://your-site.com</code>. The{" "}
          <Link href="/guides/common-accessibility-issues" className="text-link">
            common issues guide
          </Link>{" "}
          has more fixes, and <Link href="/method" className="text-link">the method page</Link>{" "}
          explains what the scan covers.
        </p>
      </ContentArticle>
    </MarketingShell>
  );
}
