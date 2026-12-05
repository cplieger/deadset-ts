/**
 * The files of a run a report could not name or the run cannot read, each ending the run
 * before any finding list: a path holding a character the report's path form refuses ends
 * it as `unreportable-path`, and a source file of the program the compiler could not read
 * as `unreadable-document` (`analysis.3`, `setup-failures.9`), so neither is dropped
 * silently with the references it makes.
 */

import { type Failure, failureExit, FailureExit } from "../failure.ts";
import type { Host } from "../host.ts";
import { bytewise } from "../text/compare.ts";
import { relativePath } from "../paths.ts";

/**
 * Whether the report's path form refuses one character: U+0000 to U+001F and U+007F, the
 * set `relative_path` of the finding schema refuses.
 */
function unreportable(point: number): boolean {
  return point <= 0x1f || point === 0x7f;
}

/**
 * One path with each character the report's path form refuses spelled `\u{H}`, in
 * uppercase hexadecimal with no leading zero, and every other character as it is.
 */
export function escapePath(path: string): string {
  let spelled = "";
  for (const one of path) {
    const point = one.codePointAt(0) ?? 0;
    spelled += unreportable(point) ? `\\u{${point.toString(16).toUpperCase()}}` : one;
  }
  return spelled;
}

/** Whether one path holds a character the report's path form refuses. */
function holdsUnreportable(path: string): boolean {
  for (const one of path) {
    if (unreportable(one.codePointAt(0) ?? 0)) {
      return true;
    }
  }
  return false;
}

/**
 * Ends the run with `unreportable-path` naming every path below the target root that holds
 * a character the report's path form refuses, each escaped, sorted and named once. A path
 * outside the target root is left to the check that names the target it lies outside.
 */
export function refuseUnreportablePaths(absoluteRoot: string, paths: Iterable<string>): void {
  const named = new Set<string>();
  for (const path of paths) {
    const below = relativePath(absoluteRoot, path);
    if (below !== undefined && holdsUnreportable(below)) {
      named.add(escapePath(below));
    }
  }
  if (named.size > 0) {
    throw failureExit(
      "unreportable-path",
      `a report of the target cannot name ${[...named].sort(bytewise).join(", ")}, since each holds a character in U+0000 to U+001F or U+007F, written here as \\u{H}; rename each such file or directory`,
    );
  }
}

/** The reason one read of `path` failed, or undefined where it succeeds. */
function readFailure(host: Host, path: string): string | undefined {
  try {
    host.readFile(path, 0);
    return undefined;
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Ends the run with `unreadable-document` naming every file below the target root that a
 * project's configuration lists, that its program does not hold, and that is present as a
 * regular file the run cannot read, the first by path on the class line: the compiler leaves
 * such a file out of the program, which would drop the references it makes. A listed file
 * that is absent, or that the program leaves out and the run can read, ends nothing.
 */
export function refuseUnreadableSources(
  host: Host,
  absoluteRoot: string,
  projects: readonly {
    readonly rootFiles: readonly string[];
    readonly held: ReadonlySet<string>;
  }[],
): void {
  const unread = new Map<string, string>();
  for (const { rootFiles, held } of projects) {
    for (const file of rootFiles) {
      const below = relativePath(absoluteRoot, file);
      if (
        below === undefined ||
        held.has(file) ||
        unread.has(below) ||
        host.kindOf(file) !== "file"
      ) {
        continue;
      }
      const reason = readFailure(host, file);
      if (reason !== undefined) {
        unread.set(below, reason);
      }
    }
  }
  const [first, ...rest] = [...unread].sort(([a], [b]) => bytewise(a, b));
  if (first === undefined) {
    return;
  }
  const line = ([path, reason]: readonly [string, string]): Failure => ({
    failureClass: "unreadable-document",
    detail: `${escapePath(path)}: a source file of the program the run cannot read: ${reason}: make it a regular file inside the target root that the run can read, or remove it`,
  });
  throw new FailureExit([line(first), ...rest.map(line)]);
}
