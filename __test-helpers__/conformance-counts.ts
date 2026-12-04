import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./fixtures.ts";

/**
 * The README's statement of the corpus result, between one pair of markers the corpus run
 * rewrites from the results document it commits, so the README never claims more than the
 * record holds.
 */
export const README_FILE = "README.md";
export const COUNTS_OPEN = "<!-- conformance-counts -->";
export const COUNTS_CLOSE = "<!-- /conformance-counts -->";

/** The counts a results document records over a run. */
export interface RecordedCounts {
  readonly result: string;
  readonly totals: {
    readonly fixtures: number;
    readonly pass: number;
    readonly gap: number;
    readonly fail: number;
    readonly held: number;
  };
}

/** The phrase for one count: none, one, or the plural form with the number. */
function counted(n: number, none: string, one: string, many: (n: string) => string): string {
  if (n === 0) {
    return none;
  }
  return n === 1 ? one : many(String(n));
}

/** The text of the README's counts section, written from a full run's results document. */
export function conformanceCounts(results: RecordedCounts): string {
  const { totals } = results;
  const tally = [
    `${String(totals.pass)} pass, `,
    counted(
      totals.gap,
      "none is a gap",
      "1 is a gap the analyzer declares",
      (n) => `${n} are gaps the analyzer declares`,
    ),
    " and ",
    counted(totals.fail, "none fails", "1 fails", (n) => `${n} fail`),
    ", and ",
    counted(
      totals.held,
      "no known false finding is held",
      "1 known false finding is held",
      (n) => `${n} known false findings are held`,
    ),
  ].join("");
  return `It answers all ${String(totals.fixtures)} of the Contract's conformance fixtures that carry a TypeScript rendering, with the result ${results.result}: ${tally}. Every report names that result.`;
}

/**
 * The text between the README's one pair of counts markers, and the offsets of that text,
 * or undefined when the page holds no single pair in order.
 */
export function countsSection(
  body: string,
): { readonly text: string; readonly start: number; readonly end: number } | undefined {
  if (body.split(COUNTS_OPEN).length !== 2 || body.split(COUNTS_CLOSE).length !== 2) {
    return undefined;
  }
  const start = body.indexOf(COUNTS_OPEN) + COUNTS_OPEN.length;
  const end = body.indexOf(COUNTS_CLOSE);
  return end < start ? undefined : { text: body.slice(start, end), start, end };
}

/** Rewrites the README's counts section from a full run's results document. */
export function writeConformanceCounts(results: RecordedCounts): void {
  const path = join(ROOT, README_FILE);
  const body = readFileSync(path, "utf8");
  const section = countsSection(body);
  if (section === undefined) {
    throw new Error(`${README_FILE} holds no single conformance-counts section`);
  }
  writeFileSync(
    path,
    body.slice(0, section.start) + conformanceCounts(results) + body.slice(section.end),
  );
}
