/**
 * The environment as the user's shell gave it. `cli.ts` must import this before
 * `dotenv/config`: a project's `.env` may come from someone else, and values such as
 * NODE_OPTIONS or a Playwright download host would run its code in a child process.
 */
export const shellEnv: Readonly<Record<string, string | undefined>> = { ...process.env };
