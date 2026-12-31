"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { rememberRegrade } from "@/lib/grade-compare";
import { regradePath } from "@/lib/grade-share";

/** "Grade again" link. With a finished grade's token, the new result shows what changed since it. */
export function RegradeLink({
  entryUrl,
  fromToken,
  className,
  children,
}: {
  entryUrl: string;
  fromToken?: string;
  className?: string;
  children: ReactNode;
}) {
  const remember = () => {
    if (fromToken) rememberRegrade(fromToken);
  };
  return (
    <Link href={regradePath(entryUrl)} className={className} onClick={remember} onAuxClick={remember}>
      {children}
    </Link>
  );
}
