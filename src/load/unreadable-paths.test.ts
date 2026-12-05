import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { nodeHost } from "../../bin/node-host.ts";
import { FailureExit } from "../failure.ts";
import type { Host } from "../host.ts";
import { run, type Writer } from "../run.ts";
import {
  escapePath,
  namedByRelativeSpecifier,
  refuseUnreadableSources,
  refuseUnreportablePaths,
} from "./unreadable-paths.ts";

/** The bound on one case, each of which opens the compiler over a written tree. */
const LOAD_TIMEOUT = 60_000;

/** The bytes each output path holds before a run that must leave it alone. */
const KEPT = "kept\n";

class MemoryWriter implements Writer {
  text = "";
  write(text: string): void {
    this.text += text;
  }
}

/** A tree written below a fresh directory, removed after the case. */
function tree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), "deadset-ts-unreadable-paths-"));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** An application whose one entry file calls a function `caller` names. */
function application(caller: string, extra: Readonly<Record<string, string>> = {}) {
  return {
    "package.json": '{ "name": "@example/app", "private": true, "type": "module" }\n',
    "tsconfig.json":
      '{ "compilerOptions": { "strict": true, "module": "nodenext", "noEmit": true, "allowImportingTsExtensions": true }, "include": ["src"] }\n',
    "deadset.json":
      '{ "target": { "kind": "application" }, "ts": { "entry_files": ["src/main.ts"] } }\n',
    "src/main.ts": `import { call } from "./${caller}";\ncall();\n`,
    [`src/${caller}`]:
      'import { used } from "./used.ts";\nexport function call(): void { used(); }\n',
    "src/used.ts": "export function used(): void {}\n",
    ...extra,
  };
}

/** One analyze run over `root` writing both documents over pre-existing bytes. */
function analyze(root: string) {
  const report = join(root, "report.json");
  const facts = join(root, "facts.json");
  writeFileSync(report, KEPT);
  writeFileSync(facts, KEPT);
  const host: Host = { ...nodeHost(), workingDirectory: () => root };
  const out = new MemoryWriter();
  const err = new MemoryWriter();
  const code = run(
    ["analyze", "--target=.", `--report=${report}`, `--facts=${facts}`],
    out,
    err,
    host,
  );
  return {
    code,
    out: out.text,
    err: err.text,
    lines: err.text.split("\n").filter((line) => line !== ""),
    report: readFileSync(report, "utf8"),
    facts: readFileSync(facts, "utf8"),
  };
}

/** The class line `run failure: unreportable-path` naming `named`, in this module's spelling. */
function unreportable(named: string): string {
  return `run failure: unreportable-path: a report of the target cannot name ${named}, since each holds a character in U+0000 to U+001F or U+007F, written here as \\u{H}; rename each such file or directory`;
}

describe("a file of the program whose path a report cannot spell", () => {
  it.each<[string, Readonly<Record<string, string>>, string]>([
    [
      "a source holding U+0001 that is the only caller",
      application("caller\u0001.ts"),
      "src/caller\\u{1}.ts",
    ],
    [
      "a source holding U+007F that is the only caller",
      application("caller\u007f.ts"),
      "src/caller\\u{7F}.ts",
    ],
    [
      "a source holding U+001F that holds no finding",
      application("caller.ts", { "src/quiet\u001f.ts": "export {};\n" }),
      "src/quiet\\u{1F}.ts",
    ],
    [
      "a source below a directory holding U+0002",
      application("caller.ts", { "src/d\u0002/x.ts": "export {};\n" }),
      "src/d\\u{2}/x.ts",
    ],
    [
      "two sources, named in one failure in byte order",
      application("caller.ts", {
        "src/b\u0003.ts": "export {};\n",
        "src/a\u0004.ts": "export {};\n",
      }),
      "src/a\\u{4}.ts, src/b\\u{3}.ts",
    ],
    [
      "the project path of a derived configuration the run drops",
      {
        "package.json": '{ "name": "@example/app", "private": true, "type": "module" }\n',
        "tsconfig.json": '{ "include": ["*.ts"] }\n',
        "main.ts": "console.log(1);\n",
        "tools\u0005/tsconfig.json": '{ "include": ["none/*.ts"] }\n',
        "deadset.json": '{ "target": { "kind": "application" } }\n',
      },
      "tools\\u{5}/tsconfig.json",
    ],
  ])(
    "ends the run as unreportable-path naming it escaped, before any finding list: %s",
    (_what, files, named) => {
      const ran = analyze(tree(files));

      expect(ran.code, ran.err).toBe(3);
      expect(ran.lines.filter((line) => /^(setup|run) failure: /u.test(line))).toEqual([
        unreportable(named),
      ]);
      expect(
        [...ran.err].filter((one) => one !== "\n" && /\p{Cc}/u.test(one) && one <= "\u007f"),
      ).toEqual([]);
      expect(ran.out).toBe("");
      expect(ran.report).toBe(KEPT);
      expect(ran.facts).toBe(KEPT);
    },
    LOAD_TIMEOUT,
  );

  it.each<[string, Readonly<Record<string, string>>]>([
    ["a C1 character", application("caller\u0085.ts")],
    ["a bidirectional control", application("caller\u202e.ts")],
    ["a file no project compiles", application("caller.ts", { "notes/n\u0001.txt": "a note\n" })],
  ])(
    "runs to its report where the name holds %s",
    (_what, files) => {
      const ran = analyze(tree(files));

      expect(ran.code, ran.err).toBe(0);
      expect(ran.report).not.toBe(KEPT);
    },
    LOAD_TIMEOUT,
  );
});

describe("a configuration document whose name a report cannot spell", () => {
  it(
    "ends the run as unreportable-path where a finding would name it, and runs where none would",
    () => {
      const document = "c\u0001.json";
      const root = tree(
        application("caller.ts", {
          [document]:
            '{ "target": { "kind": "application" }, "ts": { "entry_files": ["src/main.ts"] }, "roots": { "patterns": ["ts://@example/app/src/main.ts#nothing"] } }\n',
          "quiet.json":
            '{ "target": { "kind": "application" }, "ts": { "entry_files": ["src/main.ts"] } }\n',
        }),
      );
      const host: Host = { ...nodeHost(), workingDirectory: () => root };
      const err = new MemoryWriter();

      const code = run(
        ["analyze", "--target=.", `--config=${document}`, `--report=${join(root, "report.json")}`],
        new MemoryWriter(),
        err,
        host,
      );

      expect(code, err.text).toBe(3);
      expect(err.text.split("\n").filter((line) => /^(setup|run) failure: /u.test(line))).toEqual([
        unreportable("c\\u{1}.json"),
      ]);
      const quiet = new MemoryWriter();
      expect(
        run(
          [
            "analyze",
            "--target=.",
            "--config=quiet.json",
            `--report=${join(root, "quiet.report.json")}`,
          ],
          new MemoryWriter(),
          quiet,
          host,
        ),
        quiet.text,
      ).toBe(0);
    },
    LOAD_TIMEOUT,
  );
});

describe("a target directory whose name a report cannot spell", () => {
  it(
    "ends the run as unreportable-path naming the target as the report would, escaped",
    () => {
      const parent = tree({});
      const target = join(parent, "t\u0001");
      mkdirSync(target);
      for (const [path, text] of Object.entries(application("caller.ts"))) {
        mkdirSync(dirname(join(target, path)), { recursive: true });
        writeFileSync(join(target, path), text);
      }
      const host: Host = { ...nodeHost(), workingDirectory: () => parent };
      const err = new MemoryWriter();

      const code = run(
        ["analyze", "--target=t\u0001", `--report=${join(parent, "report.json")}`],
        new MemoryWriter(),
        err,
        host,
      );

      expect(code, err.text).toBe(3);
      expect(err.text.split("\n").filter((line) => /^(setup|run) failure: /u.test(line))).toEqual([
        unreportable("t\\u{1}"),
      ]);
    },
    LOAD_TIMEOUT,
  );
});

describe("the spelling of an unreportable path", () => {
  it("writes each character in U+0000 to U+001F and U+007F as \\u{H}, uppercase with no leading zero", () => {
    expect(escapePath("a\u0000b\u0009c\u001fd\u007fe")).toBe("a\\u{0}b\\u{9}c\\u{1F}d\\u{7F}e");
  });

  it("leaves every other character as it is", () => {
    expect(escapePath("é\u0085\u202e\u2028 %#/x.ts")).toBe("é\u0085\u202e\u2028 %#/x.ts");
  });

  it("names nothing outside the target root, which another check refuses", () => {
    expect(() => {
      refuseUnreportablePaths("/t", ["/elsewhere/a\u0001.ts", "/t/ok.ts"]);
    }).not.toThrow();
  });
});

describe("a source file a configuration lists that its program does not hold", () => {
  /** A host whose reads of `refused` fail with `reason`, and whose every path is a file. */
  function refusing(refused: ReadonlySet<string>): Host {
    return {
      ...nodeHost(),
      kindOf: (path) => (path.endsWith("absent.ts") ? "absent" : "file"),
      readFile: (path) => {
        if (refused.has(path)) {
          throw new Error("EACCES: permission denied");
        }
        return "";
      },
    };
  }

  it("ends the run as unreadable-document naming each file the run cannot read, the first on the class line", () => {
    const thrown = (() => {
      try {
        refuseUnreadableSources(refusing(new Set(["/t/src/b.ts", "/t/src/a\u0001.ts"])), "/t", [
          {
            rootFiles: ["/t/src/main.ts", "/t/src/b.ts", "/t/src/a\u0001.ts", "/t/src/absent.ts"],
            held: new Set(["/t/src/main.ts"]),
          },
          { rootFiles: ["/t/src/b.ts"], held: new Set() },
        ]);
        return undefined;
      } catch (error: unknown) {
        return error;
      }
    })();

    expect(thrown).toBeInstanceOf(FailureExit);
    expect((thrown as FailureExit).failures).toEqual([
      {
        failureClass: "unreadable-document",
        detail:
          "src/a\\u{1}.ts: a source file of the program the run cannot read: EACCES: permission denied: make it a regular file inside the target root that the run can read, or remove it",
      },
      {
        failureClass: "unreadable-document",
        detail:
          "src/b.ts: a source file of the program the run cannot read: EACCES: permission denied: make it a regular file inside the target root that the run can read, or remove it",
      },
    ]);
  });

  it("ends nothing where every listed file the program leaves out reads, is absent or lies outside the target", () => {
    expect(() => {
      refuseUnreadableSources(refusing(new Set(["/elsewhere/x.ts"])), "/t", [
        {
          rootFiles: ["/t/src/left-out.ts", "/t/src/absent.ts", "/elsewhere/x.ts"],
          held: new Set(),
        },
      ]);
    }).not.toThrow();
  });
});

describe("the files a relative module specifier may name", () => {
  it("are the path, the source a written output extension stands for, and each extension and index file of an extensionless path", () => {
    expect(namedByRelativeSpecifier("/t/src/main.ts", "./caller.js")).toEqual([
      "/t/src/caller.js",
      "/t/src/caller.ts",
      "/t/src/caller.tsx",
    ]);
    expect(namedByRelativeSpecifier("/t/src/main.ts", "../lib/x.mjs")).toEqual([
      "/t/lib/x.mjs",
      "/t/lib/x.mts",
    ]);
    expect(namedByRelativeSpecifier("/t/src/main.ts", "./caller")).toContain("/t/src/caller.ts");
    expect(namedByRelativeSpecifier("/t/src/main.ts", "./caller")).toContain(
      "/t/src/caller/index.ts",
    );
  });

  it("are none for a bare or absolute specifier", () => {
    expect(namedByRelativeSpecifier("/t/src/main.ts", "lodash")).toEqual([]);
    expect(namedByRelativeSpecifier("/t/src/main.ts", "/abs/x.ts")).toEqual([]);
    expect(namedByRelativeSpecifier("/t/src/main.ts", "")).toEqual([]);
  });
});
