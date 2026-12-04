import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  conformanceCounts,
  countsSection,
  README_FILE,
  type RecordedCounts,
} from "../__test-helpers__/conformance-counts.ts";
import { ROOT } from "../__test-helpers__/fixtures.ts";

const RESULTS_FILE = "conformance-results.json";
const REGENERATE = "UPDATE_GOLDEN=1 npx vitest --run src/conformance.corpus.test.ts";

function counts(result: string, totals: RecordedCounts["totals"]): RecordedCounts {
  return { result, totals };
}

describe("the README's conformance counts", () => {
  it("are the ones the committed results document records, from a full run", () => {
    const recorded = JSON.parse(readFileSync(join(ROOT, RESULTS_FILE), "utf8")) as RecordedCounts;
    const section = countsSection(readFileSync(join(ROOT, README_FILE), "utf8"));

    expect(
      recorded.result,
      `${RESULTS_FILE} records a diagnostic run, which states no conformance result`,
    ).not.toBe("diagnostic");
    expect(section, `${README_FILE} holds no single conformance-counts section`).toBeDefined();
    expect(
      section?.text,
      `${README_FILE} differs from ${RESULTS_FILE} (regenerate with ${REGENERATE})`,
    ).toBe(conformanceCounts(recorded));
  });

  it("spell each count at none, one and many", () => {
    expect(
      conformanceCounts(counts("fail", { fixtures: 9, pass: 3, gap: 2, fail: 1, held: 1 })),
    ).toBe(
      "It answers all 9 of the Contract's conformance fixtures that carry a TypeScript rendering, with the result fail: 3 pass, 2 are gaps the analyzer declares and 1 fails, and 1 known false finding is held. Every report names that result.",
    );
    expect(
      conformanceCounts(counts("pass", { fixtures: 4, pass: 4, gap: 0, fail: 0, held: 0 })),
    ).toContain(": 4 pass, none is a gap and none fails, and no known false finding is held.");
    expect(
      conformanceCounts(counts("fail", { fixtures: 7, pass: 1, gap: 1, fail: 2, held: 3 })),
    ).toContain(
      ": 1 pass, 1 is a gap the analyzer declares and 2 fail, and 3 known false findings are held.",
    );
  });

  it("find no section where a page holds no pair of markers, two pairs, or a pair out of order", () => {
    expect(countsSection("no markers")).toBeUndefined();
    expect(
      countsSection(
        "<!-- conformance-counts -->a<!-- /conformance-counts --><!-- conformance-counts -->b<!-- /conformance-counts -->",
      ),
    ).toBeUndefined();
    expect(
      countsSection("<!-- /conformance-counts -->a<!-- conformance-counts -->"),
    ).toBeUndefined();
    expect(countsSection("x<!-- conformance-counts -->a<!-- /conformance-counts -->y")?.text).toBe(
      "a",
    );
  });
});
