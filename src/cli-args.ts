import { InvalidArgumentError } from "commander";

/** Largest persona count accepted from the CLI, so a typo cannot fan out into a huge model call. */
export const MAX_PERSONA_COUNT = 20;

/** Largest crawl budget accepted from the CLI. */
export const MAX_PAGES_LIMIT = 1000;

/**
 * Build a commander option parser for a whole number in [1, max]. Rejects "abc", "0", "-3",
 * "2.5" and "5x" up front with a usage error, instead of letting NaN reach the crawler or a
 * model prompt ("Generate NaN personas").
 */
export function positiveIntOption(name: string, max: number): (value: string) => number {
  return (value: string): number => {
    if (!/^\d+$/.test(value.trim())) {
      throw new InvalidArgumentError(`${name} must be a whole number from 1 to ${max}.`);
    }
    const n = Number(value.trim());
    if (!Number.isSafeInteger(n) || n < 1 || n > max) {
      throw new InvalidArgumentError(`${name} must be a whole number from 1 to ${max}.`);
    }
    return n;
  };
}
