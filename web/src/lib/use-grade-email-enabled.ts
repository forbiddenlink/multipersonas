"use client";

import { useEffect, useState } from "react";

/**
 * One capability probe per page load, shared by every mounted field. The grade form and the
 * result capture both ask, and each used to send its own request. A failed probe clears the
 * cache so a later mount can try again.
 */
let probe: Promise<boolean> | null = null;

async function fetchEnabled(): Promise<boolean> {
  const res = await fetch("/api/grade/email");
  if (!res || !res.ok) throw new Error("grade email probe failed");
  const data = (await res.json()) as { enabled?: unknown };
  return data.enabled === true;
}

function gradeEmailEnabled(): Promise<boolean> {
  if (!probe) {
    probe = fetchEnabled().catch(() => {
      probe = null;
      return false;
    });
  }
  return probe;
}

/** Test seam: forget the cached probe so each test sees its own fetch stub. */
export function resetGradeEmailEnabledCache(): void {
  probe = null;
}

/**
 * Whether the server can actually deliver a grade email (mail provider configured and the
 * storage migration applied). Fail closed: false until the server says true, and false on any
 * network or parse failure, so the optional field never appears for a feature that cannot work.
 */
export function useGradeEmailEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void gradeEmailEnabled().then((value) => {
      if (!cancelled && value) setEnabled(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return enabled;
}
