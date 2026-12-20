import { describe, expect, it } from "vitest";
import { beforeSend } from "@/components/vercel-analytics";

const pv = (url: string) => ({ type: "pageview" as const, url });

describe("vercel analytics beforeSend", () => {
  it("drops share-token routes", () => {
    expect(beforeSend(pv("https://x.test/r/abcDEF123456"))).toBeNull();
    expect(beforeSend(pv("https://x.test/grade/abcDEF123456?x=1"))).toBeNull();
  });
  it("strips query and hash from other urls", () => {
    expect(beforeSend(pv("https://x.test/pricing?utm=a#top"))?.url).toBe("https://x.test/pricing");
  });
});
