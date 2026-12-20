"use client";

import { Analytics, type BeforeSend } from "@vercel/analytics/next";
import { carriesShareToken, stripQuery } from "@/lib/sentry-scrub";

// Share links (/r/<token>, /grade/<token>) carry a credential in the path, so those events
// are dropped. Every other URL is sent without its query string or hash.
export const beforeSend: BeforeSend = (event) => {
  let pathname: string;
  try {
    pathname = new URL(event.url, "https://placeholder.invalid").pathname;
  } catch {
    return null;
  }
  if (carriesShareToken(pathname) || /^\/(r|grade)\/[^/]+/.test(pathname)) return null;
  return { ...event, url: stripQuery(event.url) };
};

export function VercelAnalytics(): React.JSX.Element {
  return <Analytics beforeSend={beforeSend} />;
}
