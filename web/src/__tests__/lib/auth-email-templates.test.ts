// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const config = readFileSync(join(root, "supabase/config.toml"), "utf8");
const emails = [
  ...config.matchAll(
    /^\[auth\.email\.(?:template|notification)\.(\w+)\]\n(?:enabled = true\n)?subject = "(.+)"\ncontent_path = "(.+)"/gm
  ),
].map(([, type = "", subject = "", path = ""]) => ({ type, subject, path }));

describe("Supabase auth emails", () => {
  it("registers the confirmation and recovery emails", () => {
    expect(emails.map((email) => email.type)).toEqual(
      expect.arrayContaining(["confirmation", "recovery"])
    );
  });

  it.each(emails)("$type is branded and complete", ({ type, subject, path }) => {
    const html = readFileSync(join(root, path), "utf8");

    expect(subject).toContain("Personaudit");
    expect(html).toContain(`<title>${subject}</title>`);
    expect(html).toContain('<html lang="en"');
    if (type !== "password_changed") {
      expect(html).toMatch(/href="\{\{ \.(?:ConfirmationURL|SiteURL) \}\}/);
    }
  });
});
