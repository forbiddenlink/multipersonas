import { ImageResponse } from "next/og";
import { ogFonts } from "@/lib/og-fonts";
import { PALETTE } from "@/lib/og-palette";

export const alt = "Personaudit: free website accessibility grade";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Evidence-dossier palette as literal hex (Satori can't read CSS vars or oklch()).
// Converted from the :root tokens in globals.css.
const { desk: DESK, sheet: SHEET, ink: INK, muted: MUTED, rule: RULE, redline: REDLINE, highlight: HIGHLIGHT } = PALETTE;

export default async function OGImage() {
  const fonts = await ogFonts();
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: DESK,
          color: INK,
          padding: "64px 72px",
          fontFamily: "Newsreader, Georgia, serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "620px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "14px", fontSize: "30px", fontWeight: 600 }}>
            <svg width="34" height="34" viewBox="0 0 20 20" fill="none">
              <rect x="1.5" y="1.5" width="17" height="17" rx="1.5" stroke={REDLINE} strokeWidth="1.6" />
              <path d="M5.5 10.5l3 3 6-7" stroke={REDLINE} strokeWidth="2" strokeLinecap="square" />
            </svg>
            Personaudit
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: "76px", lineHeight: 1.02, letterSpacing: "-0.03em" }}>
              Get a free accessibility grade for your site.
            </div>
            <div
              style={{
                marginTop: "28px",
                fontSize: "26px",
                color: MUTED,
                fontFamily: "system-ui, sans-serif",
                lineHeight: 1.4,
              }}
            >
              Check up to 10 public pages. See what failed and how to fix it.
            </div>
          </div>
          <div style={{ display: "flex", fontSize: "18px", color: MUTED, fontFamily: "Plex Mono, monospace", letterSpacing: "0.08em" }}>
            PERSONAUDIT.COM
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginLeft: "auto",
            width: "380px",
            backgroundColor: SHEET,
            border: `1px solid ${RULE}`,
            padding: "36px 32px",
            transform: "rotate(1.5deg)",
          }}
        >
          <div style={{ fontSize: "30px", lineHeight: 1.15, borderBottom: `3px solid ${INK}`, paddingBottom: "18px" }}>
            What the report shows
          </div>
          <div style={{ display: "flex", marginTop: "22px", fontSize: "20px", lineHeight: 1.45 }}>
            <span style={{ backgroundColor: HIGHLIGHT, padding: "0 4px" }}>
              Pages evaluated, failing rules, and checks that need a person.
            </span>
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              alignSelf: "flex-end",
              marginTop: "34px",
              padding: "10px 18px",
              border: `3px solid ${REDLINE}`,
              color: REDLINE,
              fontFamily: "Plex Mono, monospace",
              fontWeight: 700,
              fontSize: "28px",
              letterSpacing: "0.02em",
              transform: "rotate(-5deg)",
            }}
          >
            axe-core
            <span style={{ fontSize: "14px", letterSpacing: "0.02em" }}>Automated checks</span>
          </div>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
