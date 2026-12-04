import { describe, expect, it } from "vitest";
import type { Confidence } from "../contract/contract.generated.ts";
import type { CompletedFinding } from "../finding.ts";
import { cappedPublished, publishedCeiling } from "./confidence.ts";
import type { EmitterInput } from "./emitter.ts";

const ONE = "@example/consumer";
const OTHER = "@example/other";

/** A run's input holding only what the ceiling reads: the consumers and the completeness declaration. */
function inputOf(
  declared: readonly string[],
  loaded: readonly string[],
  complete: boolean,
): EmitterInput {
  return {
    boundary: { consumers: { declared, loaded } },
    config: { consumers: { complete } },
  } as unknown as EmitterInput;
}

describe("the published-API ceiling", () => {
  const cases: readonly (readonly [
    string,
    readonly string[],
    readonly string[],
    boolean,
    Confidence,
  ])[] = [
    ["an open set whose consumer loaded", [ONE], [ONE], false, "possible"],
    ["an open set declaring no consumer", [], [], false, "possible"],
    ["a complete set declaring no consumer", [], [], true, "possible"],
    ["a complete set whose every consumer loaded", [ONE, OTHER], [ONE, OTHER], true, "certain"],
    [
      "a complete set where exactly one distinct consumer did not load",
      [ONE, OTHER],
      [ONE],
      true,
      "probable",
    ],
    ["a complete set where two consumers did not load", [ONE, OTHER], [], true, "possible"],
    [
      "a complete set where one consumer loaded under an id nobody declared",
      [ONE, OTHER],
      ["@example/unknown"],
      true,
      "possible",
    ],
    [
      "a complete set declaring one consumer twice that loaded once",
      [ONE, ONE],
      [ONE],
      true,
      "certain",
    ],
    [
      "a complete set declaring one failed consumer twice beside a loaded one",
      [OTHER, ONE, OTHER],
      [ONE],
      true,
      "probable",
    ],
  ];
  for (const [name, declared, loaded, complete, want] of cases) {
    it(`is ${want} for ${name}`, () => {
      expect(publishedCeiling(inputOf(declared, loaded, complete))).toBe(want);
    });
  }
});

describe("the cap of the published API", () => {
  const finding = (code: string, confidence: Confidence): CompletedFinding =>
    ({
      code,
      confidence,
      reachabilityClass: "certain",
      componentConfidence: confidence,
    }) as unknown as CompletedFinding;

  it("lowers only an unused-export finding about the published API, and only its confidence", () => {
    const got = cappedPublished(
      [
        finding("DS1001", "certain"),
        finding("DS1001", "certain"),
        finding("DS1003", "certain"),
        finding("DS1001", "probable"),
      ],
      [true, false, true, true],
      "possible",
    );

    expect(
      got.map((one) => [one.code, one.confidence, one.reachabilityClass, one.componentConfidence]),
    ).toEqual([
      ["DS1001", "possible", "certain", "certain"],
      ["DS1001", "certain", "certain", "certain"],
      ["DS1003", "certain", "certain", "certain"],
      ["DS1001", "possible", "certain", "probable"],
    ]);
  });

  it("never raises a confidence above the one the finding carried", () => {
    const got = cappedPublished([finding("DS1001", "possible")], [true], "certain");

    expect(got.map((one) => one.confidence)).toEqual(["possible"]);
  });
});
