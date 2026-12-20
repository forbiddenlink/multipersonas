"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function GradePersonaPoll({ remainingMs }: { remainingMs: number }) {
  const router = useRouter();
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const refresh = setInterval(() => router.refresh(), 6000);
    const expiry = setTimeout(() => {
      clearInterval(refresh);
      setExpired(true);
      router.refresh();
    }, remainingMs);
    return () => {
      clearInterval(refresh);
      clearTimeout(expiry);
    };
  }, [router, remainingMs]);

  return (
    <p role="status" className="text-sm text-muted-foreground">
      {expired ? "The AI visitor did not return a result in time." : "An AI visitor is exploring the site. Your accessibility grade is ready above."}
      {expired && (
        <button type="button" onClick={() => router.refresh()} className="text-link ml-2">
          Check again
        </button>
      )}
    </p>
  );
}
