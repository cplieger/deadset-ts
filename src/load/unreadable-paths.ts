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
import { dirnamePath, joinPath, relativePath, resolvePath } from "../paths.ts";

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
 * Ends the run with `unreportable-path` naming every report-relative path of `paths` that
 * holds a character the report's path form refuses, each escaped, sorted and named once.
 */
export function refuseUnreportable(paths: Iterable<string>): void {
  const named = new Set<string>();
  for (const path of paths) {
    if (holdsUnreportable(path)) {
      named.add(escapePath(path));
    }
  }
  if (named.size > 0) {
    throw failureExit(
      "unreportable-path",
      `a report of the target cannot name ${[...named].sort(bytewise).join(", ")}, since each holds a character in U+0000 to U+001F or U+007F, written here as \\u{H}; rename each such file or directory`,
    );
  }
}

/**
 * Ends the run as {@link refuseUnreportable} does over every path of `paths` below the
 * target root. A path outside the target root is left to the check that names the target it
 * lies outside.
 */
export function refuseUnreportablePaths(absoluteRoot: string, paths: Iterable<string>): void {
  refuseUnreportable(
    [...paths].flatMap((path) => {
      const below = relativePath(absoluteRoot, path);
      return below === undefined ? [] : [below];
    }),
  );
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

/** The relative specifier's extensions, each with the source extensions it may name. */
const SOURCE_FOR: readonly (readonly [RegExp, readonly string[]])[] = [
  [/\.js$/u, [".ts", ".tsx"]],
  [/\.jsx$/u, [".tsx"]],
  [/\.mjs$/u, [".mts"]],
  [/\.cjs$/u, [".cts"]],
];

/** The extensions and index files an extensionless relative specifier may name. */
const APPENDED = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs"];

/**
 * The files one relative module specifier of `importer` may name, absolute: the path
 * itself, the source a written output extension stands for, and for an extensionless
 * path each extension and index file module resolution tries. A bare specifier names none.
 */
export function namedByRelativeSpecifier(importer: string, specifier: string): string[] {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
    return [];
  }
  const base = resolvePath(dirnamePath(importer), specifier);
  const mapped = SOURCE_FOR.flatMap(([pattern, sources]) =>
    pattern.test(base) ? sources.map((one) => base.replace(pattern, one)) : [],
  );
  const appended = /\.[^./]+$/u.test(base)
    ? []
    : APPENDED.flatMap((one) => [`${base}${one}`, joinPath(base, `index${one}`)]);
  return [base, ...mapped, ...appended];
}

/**
 * Ends the run with `unreadable-document` naming every file of `files` below the target
 * root that is present as a regular file the run cannot read, escaped, the first by path on
 * the class line: the compiler leaves such a file out of the program, which would drop the
 * references it makes. A file that is absent, that reads, or that lies outside the target
 * ends nothing.
 */
export function refuseUnreadable(host: Host, absoluteRoot: string, files: Iterable<string>): void {
  const unread = new Map<string, string>();
  for (const file of files) {
    const below = relativePath(absoluteRoot, file);
    if (below === undefined || unread.has(below) || host.kindOf(file) !== "file") {
      continue;
    }
    const reason = readFailure(host, file);
    if (reason !== undefined) {
      unread.set(below, reason);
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

/**
 * Ends the run as {@link refuseUnreadable} does over every file a project's configuration
 * lists that its program does not hold.
 */
export function refuseUnreadableSources(
  host: Host,
  absoluteRoot: string,
  projects: readonly {
    readonly rootFiles: readonly string[];
    readonly held: ReadonlySet<string>;
  }[],
): void {
  refuseUnreadable(
    host,
    absoluteRoot,
    projects.flatMap(({ rootFiles, held }) => rootFiles.filter((file) => !held.has(file))),
  );
}
