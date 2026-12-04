/**
 * Declaration files written beside the source modules they type (references-ts.45): the
 * compiler resolves an import of `x.mjs` to `x.d.mts` where both exist, while the runtime
 * loads `x.mjs`, so a use of the declaration file is a use of the source module.
 */

import { aliasChains } from "../alias-chain.ts";
import type { Host } from "../host.ts";
import type { Inventory } from "../inventory.ts";
import { exportTables } from "../roots/root-set.ts";
import { isAnswered } from "../query.ts";
import type { ProjectView } from "../session.ts";
import type { SourceFiles } from "../source-files.ts";

/**
 * Each declaration file's extension, with the extension of the source module it types when
 * it is written beside one.
 */
export const SIDECARS: readonly (readonly [declaration: string, source: string])[] = [
  [".d.mts", ".mjs"],
  [".d.cts", ".cjs"],
  [".d.ts", ".js"],
];

/** Each export name of one module, with the declarations its alias chain reaches, in chain order. */
export type ExportNames = ReadonlyMap<string, readonly string[]>;

/**
 * The export names of each own file of one project that is one side of a declaration file
 * and the source module beside it, by its path below the target root: a declaration file
 * whose source module exists, and a source module whose declaration file exists. A module
 * that assigns its whole value (`export =` in a declaration file, `module.exports =` in a
 * CommonJS module) carries it under the name `export=`, as the checker binds it. A file
 * whose export table the checker left unanswered is absent.
 */
export function sidecarExports<Brand>(
  project: ProjectView<Brand>,
  held: Inventory,
  host: Host,
  own: SourceFiles,
): ReadonlyMap<string, ExportNames> {
  const sides = [...own.byPath].filter(([, file]) =>
    SIDECARS.some(([declaration, source]) => {
      const name = file.fileName;
      if (name.endsWith(declaration)) {
        return host.kindOf(`${name.slice(0, -declaration.length)}${source}`) === "file";
      }
      return (
        name.endsWith(source) &&
        host.kindOf(`${name.slice(0, -source.length)}${declaration}`) === "file"
      );
    }),
  );
  if (sides.length === 0) {
    return new Map();
  }
  const files = sides.map(([, file]) => file);
  const { named } = exportTables(project, held, files);
  const modules = project.symbolsAt(files.map((file) => project.handle(file)));
  const chains = aliasChains(project, held);
  return new Map(
    sides.flatMap(([path, file], index) => {
      const names = named.get(file.fileName);
      if (names === undefined) {
        return [];
      }
      const module = modules[index];
      const table =
        module === undefined || !isAnswered(module) ? undefined : project.queries.exportsOf(module);
      const assigned = table === undefined || !isAnswered(table) ? undefined : table.get("export=");
      if (assigned === undefined) {
        return [[path, names] as const];
      }
      const whole = chains.chainOf(assigned).map((target) => target.id);
      return [[path, new Map([...names, ["export=", whole]])] as const];
    }),
  );
}
