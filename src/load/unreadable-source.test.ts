import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { nodeHost } from "../../bin/node-host.ts";
import type { Host } from "../host.ts";
import { run, type Writer } from "../run.ts";

/** The bound on the case, which opens the compiler over a written tree. */
const LOAD_TIMEOUT = 60_000;

/** The bytes each output path holds before the run, which it must leave alone. */
const KEPT = "kept\n";

/**
 * Whether a mode of 0 makes a file unopenable for this process: root reads it anyway, and
 * Windows has no such mode, which is why the corpus cannot render this case (`analysis.3`).
 */
const MODE_BINDS = process.platform !== "win32" && process.getuid?.() !== 0;

class MemoryWriter implements Writer {
  text = "";
  write(text: string): void {
    this.text += text;
  }
}

describe("a source file of the program the run cannot open (analysis.3)", () => {
  it.skipIf(!MODE_BINDS).each([
    ["the configuration lists", '"include": ["src"]'],
    ["only an import names", '"files": ["src/main.ts"]'],
  ])(
    "ends the run as unreadable-document naming it, before any finding list, rather than reporting what it alone calls, where %s it",
    (_how, inputs) => {
      const root = mkdtempSync(join(tmpdir(), "deadset-ts-unreadable-source-"));
      const caller = join(root, "src", "caller.ts");
      onTestFinished(() => {
        chmodSync(caller, 0o644);
        rmSync(root, { recursive: true, force: true });
      });
      const files: Readonly<Record<string, string>> = {
        "package.json": '{ "name": "@example/app", "private": true, "type": "module" }\n',
        "tsconfig.json": `{ "compilerOptions": { "strict": true, "module": "nodenext", "noEmit": true, "allowImportingTsExtensions": true }, ${inputs} }\n`,
        "deadset.json":
          '{ "target": { "kind": "application" }, "ts": { "entry_files": ["src/main.ts"] } }\n',
        "src/main.ts": 'import { call } from "./caller.ts";\ncall();\n',
        "src/caller.ts":
          'import { used } from "./used.ts";\nexport function call(): void { used(); }\n',
        "src/used.ts": "export function used(): void {}\n",
        "report.json": KEPT,
        "facts.json": KEPT,
      };
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      }
      chmodSync(caller, 0);
      const host: Host = { ...nodeHost(), workingDirectory: () => root };
      const out = new MemoryWriter();
      const err = new MemoryWriter();

      const code = run(
        ["analyze", "--target=.", "--report=report.json", "--facts=facts.json"],
        out,
        err,
        host,
      );

      expect(code, err.text).toBe(3);
      expect(err.text.split("\n").filter((line) => /^(setup|run) failure: /u.test(line))).toEqual([
        expect.stringMatching(
          /^setup failure: unreadable-document: src\/caller\.ts: a source file of the program the run cannot read: .*EACCES.*: make it a regular file inside the target root that the run can read, or remove it$/u,
        ),
      ]);
      expect(out.text).toBe("");
      expect(readFileSync(join(root, "report.json"), "utf8")).toBe(KEPT);
      expect(readFileSync(join(root, "facts.json"), "utf8")).toBe(KEPT);
    },
    LOAD_TIMEOUT,
  );
});
