/**
 * The one confidence stage: what a finding claims, from the facts the run states about its
 * subject, applied in the order grammar/analysis/confidence.md gives. A finding's own
 * reachability class is capped by its kind's ceiling, then by the roots ceiling, then, for
 * a test of dead code, by the classes of what it tests; code only tests use lowers the
 * finding to `possible` on its own; an unused-export finding about a library's published API
 * is capped at the published-API ceiling; and last every finding of a dead component is
 * capped by the lowest confidence among the component's root findings.
 */

import { CODE, type Confidence } from "../contract/contract.generated.ts";
import type { CompletedFinding } from "../finding.ts";
import type { EmitterInput } from "./emitter.ts";
import { capped } from "./subjects.ts";

/** What the stage reads about one finding. */
interface ConfidenceFacts {
  /** The class the subject's evidence gives it: its reachability class, or its emitter's. */
  readonly own: Confidence;
  /** The ceiling of the finding's kind. */
  readonly kind: Confidence;
  /** The ceiling the roots the run found put on the subject. */
  readonly roots: Confidence;
  /** The ceiling of a test of dead code, `certain` for every other subject. */
  readonly tested: Confidence;
  /** Whether the subject is dead only because production code only tests use is. */
  readonly testUsed: boolean;
  /** Whether the subject is a test of dead code. */
  readonly testOfDeadCode: boolean;
}

/** What the stage answers about one finding before its component is read. */
interface Claimed {
  readonly reachabilityClass: Confidence;
  readonly confidence: Confidence;
  /**
   * Where test-used code alone lowers the confidence, the one the finding would carry
   * otherwise, which its component's cap and the dials read.
   */
  readonly componentConfidence?: Confidence;
}

/** The confidence one finding's facts give it. */
export function claimed(facts: ConfidenceFacts): Claimed {
  const untested = capped(capped(capped(facts.own, facts.kind), facts.roots), facts.tested);
  return {
    reachabilityClass: facts.testUsed && !facts.testOfDeadCode ? "possible" : facts.own,
    confidence: facts.testUsed ? "possible" : untested,
    ...(facts.testUsed ? { componentConfidence: untested } : {}),
  };
}

/**
 * The ceiling the roots the run found put on one dead subject: a subject other declarations
 * reference, found dead only because no root reaches them, is `probable` unless the
 * configuration declares the roots complete and no configuration holding the subject loads
 * a module the analysis cannot resolve, because a root the analysis cannot see would make
 * it live; every other declaration has none below `certain`.
 */
export function rootsCeiling(
  input: EmitterInput,
  reachedOnly: boolean,
  configurations: readonly string[],
): Confidence {
  const unseen = new Set((input.files.unseenLoads ?? []).map((load) => load.configuration));
  const complete = input.config.ts.roots_complete && !configurations.some((one) => unseen.has(one));
  return reachedOnly && !complete ? "probable" : "certain";
}

/** The confidence a finding gives its component's cap and the dials. */
export function componentConfidenceOf(finding: CompletedFinding): Confidence {
  return finding.componentConfidence ?? finding.confidence;
}

/**
 * The findings with every finding of a dead component capped by the lowest confidence
 * among the component's root members, and the findings `seeds` marks in order, so the
 * minimum confidence reports or withholds a component whole but for the findings test-used
 * code lowers on their own.
 */
export function coherent(
  findings: readonly CompletedFinding[],
  dead: ReadonlySet<string>,
  seeds: readonly boolean[] = [],
): readonly CompletedFinding[] {
  const lowest = new Map<string, Confidence>();
  for (const [at, finding] of findings.entries()) {
    const { id, root } = finding.component;
    if ((root || seeds[at] === true) && dead.has(id)) {
      const held = lowest.get(id);
      const own = componentConfidenceOf(finding);
      lowest.set(id, held === undefined ? own : capped(held, own));
    }
  }
  return findings.map((finding) => {
    const cap = lowest.get(finding.component.id);
    if (cap === undefined) {
      return finding;
    }
    const own = finding.componentConfidence;
    return {
      ...finding,
      confidence: capped(finding.confidence, cap),
      ...(own === undefined ? {} : { componentConfidence: capped(own, cap) }),
    };
  });
}

/**
 * The published-API ceiling of grammar/analysis/confidence.md (confidence.36) for one run:
 * where the configuration declares the consumer set complete and the scope declares at least
 * one consumer, `certain` when every distinct declared consumer loaded, `probable` when exactly
 * one did not and `possible` otherwise; `possible` for an open or empty set, which a consumer
 * the scope does not declare may extend. A declared consumer the run does not record as loaded
 * counts as one that did not load. It stops at the second distinct one.
 */
export function publishedCeiling(input: EmitterInput): Confidence {
  const { declared, loaded } = input.boundary.consumers;
  if (!input.config.consumers.complete || declared.length === 0) {
    return "possible";
  }
  const held = new Set(loaded);
  const missed = new Set<string>();
  for (const id of declared) {
    if (!held.has(id) && missed.add(id).size === 2) {
      return "possible";
    }
  }
  return missed.size === 1 ? "probable" : "certain";
}

/**
 * The findings with each unused-export finding about the published API, as `published` marks
 * them in order, capped at the run's published-API ceiling, before {@link coherent}. Its
 * reachability class keeps what it had. A component confidence the finding carries is capped
 * with it, so the component cap carries the ceiling to every finding of the root's dead
 * component, and the dials withhold or report that component whole, as confidence.28 states.
 */
export function cappedPublished(
  findings: readonly CompletedFinding[],
  published: readonly boolean[],
  ceiling: Confidence,
): readonly CompletedFinding[] {
  return findings.map((finding, at) =>
    published[at] === true && finding.code === CODE.unusedExported
      ? {
          ...finding,
          confidence: capped(finding.confidence, ceiling),
          ...(finding.componentConfidence === undefined
            ? {}
            : { componentConfidence: capped(finding.componentConfidence, ceiling) }),
        }
      : finding,
  );
}

/**
 * The findings capped by the published-API ceiling and then by the component cap, in the order
 * grammar/analysis/confidence.md (confidence.30) gives. Each finding the ceiling lowers seeds its
 * component's cap, root or not, so the component cap carries the ceiling to every finding of its
 * dead component.
 */
export function cappedInOrder(
  findings: readonly CompletedFinding[],
  published: readonly boolean[],
  ceiling: Confidence,
  dead: ReadonlySet<string>,
): readonly CompletedFinding[] {
  const ceiled = cappedPublished(findings, published, ceiling);
  const seeds = ceiled.map(
    (finding, at) =>
      findings[at] !== undefined &&
      componentConfidenceOf(finding) !== componentConfidenceOf(findings[at]),
  );
  return coherent(ceiled, dead, seeds);
}
