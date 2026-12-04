import { describe, expect, it } from "vitest";
import type { Confidence } from "../contract/contract.generated.ts";
import type { CompletedFinding } from "../finding.ts";
import { cappedInOrder, cappedPublished, coherent, publishedCeiling } from "./confidence.ts";
import { withheldOf } from "./dials.ts";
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

  it("lowers only an unused-export finding about the published API, its confidence and its component confidence", () => {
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
      ["DS1001", "possible", "certain", "possible"],
      ["DS1001", "certain", "certain", "certain"],
      ["DS1003", "certain", "certain", "certain"],
      ["DS1001", "possible", "certain", "possible"],
    ]);
  });

  it("gives no component confidence to a finding that carried none", () => {
    const [got] = cappedPublished(
      [{ code: "DS1001", confidence: "certain" } as unknown as CompletedFinding],
      [true],
      "possible",
    );

    expect(got).toEqual({ code: "DS1001", confidence: "possible" });
  });

  it("never raises a confidence above the one the finding carried", () => {
    const got = cappedPublished([finding("DS1001", "possible")], [true], "certain");

    expect(got.map((one) => one.confidence)).toEqual(["possible"]);
  });
});

describe("a capped root of a dead component under the default minimum", () => {
  // A published export nothing calls, the root, and a member that falls with it alone.
  const component = (root: boolean) => ({ id: "deadset-ts/c-0001", root });
  const findings = [
    {
      code: "DS1001",
      severity: "deny",
      confidence: "certain",
      componentConfidence: "certain",
      reachabilityClass: "certain",
      component: component(true),
    },
    {
      code: "DS1003",
      severity: "deny",
      confidence: "certain",
      reachabilityClass: "certain",
      component: component(false),
    },
  ] as unknown as CompletedFinding[];
  const published = [true, false];
  const dead = new Set(["deadset-ts/c-0001"]);
  const input = {
    config: { analysis: { min_confidence: "probable" }, severity: {} },
    swept: { opened: new Set<string>() },
  } as unknown as EmitterInput;

  it("carries the ceiling to the member, so the minimum withholds the component whole and counts none at certain", () => {
    const got = cappedInOrder(findings, published, "possible", dead);

    expect(got.map((one) => [one.code, one.confidence])).toEqual([
      ["DS1001", "possible"],
      ["DS1003", "possible"],
    ]);
    expect(withheldOf(input, got)).toEqual({ certain: 0, probable: 0, possible: 2 });
  });

  it("would count the member at certain if the ceiling came after the component cap", () => {
    const late = cappedPublished(coherent(findings, dead), published, "possible");

    expect(withheldOf(input, late).certain).toBe(1);
  });
});

describe("a capped unused export that is no root of its dead component", () => {
  // The root spare, which nothing calls, the published method kept only spare calls, and
  // the field only kept reads.
  const member = (code: string, root: boolean) =>
    ({
      code,
      severity: "deny",
      confidence: "certain",
      componentConfidence: "certain",
      reachabilityClass: "certain",
      component: { id: "deadset-ts/c-0001", root },
    }) as unknown as CompletedFinding;
  const findings = [member("DS1002", true), member("DS1001", false), member("DS1003", false)];
  const dead = new Set(["deadset-ts/c-0001"]);

  it("lowers its whole component through the component cap", () => {
    const got = cappedInOrder(findings, [false, true, false], "possible", dead);

    expect(got.map((one) => [one.code, one.confidence])).toEqual([
      ["DS1002", "possible"],
      ["DS1001", "possible"],
      ["DS1003", "possible"],
    ]);
  });

  it("seeds nothing where the ceiling lowers nothing", () => {
    const got = cappedInOrder(findings, [false, true, false], "certain", dead);

    expect(got.map((one) => one.confidence)).toEqual(["certain", "certain", "certain"]);
  });
});
