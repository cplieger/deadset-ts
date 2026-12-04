import { rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emitterInputOf, findingsOf } from "../__test-helpers__/emitter-input.ts";
import { writeProject } from "../__test-helpers__/projects.ts";
import { resolve } from "./resolve.ts";

/** A declaration file and the source module it types, as their extensions. */
interface Pair {
  readonly source: ".mjs" | ".js" | ".cjs";
  readonly declaration: ".d.mts" | ".d.ts" | ".d.cts";
  /**
   * The source module's findings. The CommonJS module's unused `spare` is not reported with
   * or without a declaration file beside it, so the declaration file changes nothing there.
   */
  readonly dead: readonly string[];
}

const PAIRS: readonly Pair[] = [
  { source: ".mjs", declaration: ".d.mts", dead: ["DS1001 views.mjs spare"] },
  { source: ".js", declaration: ".d.ts", dead: ["DS1001 views.js spare"] },
  { source: ".cjs", declaration: ".d.cts", dead: [] },
];

/** A configuration that checks TypeScript only, as a project typing its JavaScript does. */
const TYPESCRIPT_ONLY = `${JSON.stringify({
  compilerOptions: {
    strict: true,
    target: "ESNext",
    module: "NodeNext",
    moduleResolution: "nodenext",
    noEmit: true,
  },
  include: ["**/*.ts", "**/*.mts", "**/*.cts"],
})}\n`;

/**
 * Each finding of an application tree written from `files`, entered at `entries`, as
 * `<code> <path> <subject name>`, at the lowest minimum confidence.
 */
function findings(
  files: Readonly<Record<string, string>>,
  entries: readonly string[],
): readonly string[] {
  const root = writeProject({
    "tsconfig.json": TYPESCRIPT_ONLY,
    "package.json": JSON.stringify({ name: "@example/sidecars", private: true, type: "module" }),
    ...files,
  });
  try {
    const { config } = resolve({
      repository: {
        text: JSON.stringify({
          target: { kind: "application" },
          analysis: { min_confidence: "possible" },
          ts: { entry_files: entries },
        }),
        label: "deadset.json",
      },
    });
    return findingsOf(emitterInputOf(root, config)).map(
      (finding) => `${finding.code} ${finding.position.path} ${finding.symbol.name}`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** A module exporting a used and an unused function, in the module system its extension names. */
function sourceModule(source: Pair["source"]): string {
  return source === ".cjs"
    ? "exports.view = function view() {\n  return 1;\n};\nexports.spare = function spare() {\n  return 2;\n};\n"
    : "export function view() {\n  return 1;\n}\nexport function spare() {\n  return 2;\n}\n";
}

/** The declaration file typing {@link sourceModule}, the same for every module system. */
const DECLARATION =
  "export declare function view(): number;\nexport declare function spare(): number;\n";

describe.each(PAIRS)("a $source module typed by a $declaration file beside it", (pair) => {
  const views = `views${pair.source}`;
  const sidecar = `views${pair.declaration}`;
  const specifier = `./${views}`;
  const files = { [views]: sourceModule(pair.source), [sidecar]: DECLARATION };

  it("is reached by a TypeScript import the compiler resolves to the declaration file", () => {
    const importer =
      pair.source === ".cjs"
        ? `import views = require("${specifier}");\nconsole.log(views.view());\n`
        : `import { view } from "${specifier}";\nconsole.log(view());\n`;
    const main = pair.source === ".cjs" ? "main.cts" : "main.ts";
    expect(findings({ ...files, [main]: importer }, [main])).toEqual(pair.dead);
  });

  it("is reached by a JavaScript entry importing it, beside a TypeScript test that types it", () => {
    const entry = `view${pair.source}`;
    const importer =
      pair.source === ".cjs"
        ? `const { view } = require("${specifier}");\nconsole.log(view());\n`
        : `import { view } from "${specifier}";\nconsole.log(view());\n`;
    const test =
      pair.source === ".cjs"
        ? `import views = require("${specifier}");\nconsole.log(views.view());\n`
        : `import { view } from "${specifier}";\nconsole.log(view());\n`;
    const testFile = pair.source === ".cjs" ? "views.test.cts" : "views.test.ts";
    expect(findings({ ...files, [entry]: importer, [testFile]: test }, [entry])).toEqual(pair.dead);
  });
});

describe("a declaration file that types no source module beside it", () => {
  it("is judged in its own right when nothing is written beside it", () => {
    const files = {
      "types.d.ts":
        "export interface Used {\n  readonly a: number;\n}\nexport interface Spare {}\n",
      "main.ts":
        'import type { Used } from "./types.js";\nconst used: Used = { a: 1 };\nconsole.log(used.a);\n',
    };
    expect(findings(files, ["main.ts"])).toEqual(["DS1201 types.d.ts Spare"]);
  });

  it("is judged in its own right beside a module of another module system", () => {
    const files = {
      "views.mjs": "export function view() {\n  return 1;\n}\n",
      "views.d.ts":
        "export interface Used {\n  readonly a: number;\n}\nexport interface Spare {}\n",
      "main.ts":
        'import type { Used } from "./views.js";\nconst used: Used = { a: 1 };\nconsole.log(used.a);\n',
    };
    expect(findings(files, ["main.ts"])).toContain("DS1201 views.d.ts Spare");
  });
});

describe("a declaration file's declarations the source module beside it does not declare", () => {
  it("are its type surface, held by the source module, and get no finding", () => {
    const files = {
      "views.mjs": "export function view(options) {\n  return options.size;\n}\n",
      "views.d.mts":
        "export interface Options {\n  readonly size: number;\n}\nexport interface Spare {}\nexport declare function view(options: Options): number;\n",
      "main.ts": 'import { view } from "./views.mjs";\nconsole.log(view({ size: 1 }));\n',
    };
    expect(findings(files, ["main.ts"])).toEqual([]);
  });
});
