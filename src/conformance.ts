/**
 * What this analyzer states about its own conformance: its recorded result over the
 * conformance corpus and every capability it declines, which `describe` and every report
 * name.
 */
import { RECORD } from "./conformance-record.ts";

/**
 * The result one product reached over the conformance corpus. A declared gap never lowers
 * it: the result is `pass` when no fixture fails, gaps or not, and `fail` otherwise.
 */
export interface Conformance {
  readonly corpusVersion: string;
  readonly result: "pass" | "fail";
  /** `sha256:` and the lowercase hexadecimal SHA-256 of the results document the run wrote. */
  readonly digest: string;
}

/**
 * One finding this analyzer declines to report, as `conformance.json` declares it: the one
 * code row of one fixture it covers, that row's report code and the rule stating it.
 */
export interface DeclaredGap {
  readonly fixture: string;
  /** The logical name of the one code row the gap covers. */
  readonly symbol: string;
  /** The report code of that row. */
  readonly capability: string;
  /** The id of the analysis rule that states the finding, one the fixture cites. */
  readonly rule: string;
  readonly reason: string;
}

/** The conformance run this analyzer records. */
export const CONFORMANCE: Conformance = RECORD.conformance;

/** Every capability this analyzer declines, in the order `conformance.json` declares them. */
export const DECLARED_GAPS: readonly DeclaredGap[] = RECORD.gaps;
