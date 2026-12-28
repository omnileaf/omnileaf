import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { specsConsidered, unguardedSpecs } from "./emulator-only-specs.ts";

const SPECS = fileURLToPath(new URL(".", import.meta.url));

const WRITING_HELPER = `
import { execFile } from "node:child_process";

export async function asTheApp(command: string): Promise<void> {
  await execFile("adb", ["shell", "run-as", "app.example", "sh", "-c", command]);
}
`;

const GUARDED_SPEC = `
import { asTheApp } from "./helper.ts";
import { describeOnEmulator } from "./app-session.ts";

describeOnEmulator("a spec that writes", (appSession) => {
  beforeAll(async () => {
    await asTheApp("rm -f x");
  });
  test("works", async () => {
    await appSession().run("return 1;");
  });
});
`;

const WRITES_THROUGH_AN_IMPORTED_HELPER = `
import { asTheApp } from "./helper.ts";
import { useAppSession } from "./app-session.ts";

const appSession = useAppSession();

test("works", async () => {
  await asTheApp("rm -f x");
  await appSession().run("return 1;");
});
`;

const HOOK_OUTSIDE_THE_HELPER = `
import { asTheApp } from "./helper.ts";
import { describeOnEmulator } from "./app-session.ts";

afterAll(async () => {
  await asTheApp("rm -f x");
});

describeOnEmulator("a spec with a stray hook", () => {
  test("works", () => {});
});
`;

const ONLY_NAMES_THE_HELPER = `
import { asTheApp } from "./helper.ts";
import { describeOnEmulator } from "./app-session.ts";

const helper = "describeOnEmulator";
test("works", async () => {
  await asTheApp("rm -f x");
});
`;

const SPLIT_ARGUMENTS = `
import { describeOnEmulator } from "./app-session.ts";

test("clears", async () => {
  await adb("shell", "pm", "clear", "app.example");
  await adb("shell", \`rm\`, "-rf", \`\${PATH}\`);
});
`;

const HARMLESS = `
import { useAppSession } from "./app-session.ts";

const appSession = useAppSession();

test("reads", async () => {
  await appSession().run("return 1;");
});
`;

const FIXTURE_THAT_REMOVES = `
import { adbShell } from "./settings.ts";

export async function removeFixture(path: string): Promise<void> {
  await adbShell("rm", "-rf", path);
}
`;

const FIXTURE_HELPER = `
import { removeFixture } from "./fixture-remover.ts";

export function useFixture(): void {
  afterAll(() => removeFixture("x"));
}
`;

const FIXTURE_HELPER_CYCLE = `
import { useFixture } from "./fixture-helper.ts";

export const again = useFixture;
`;

const USES_THE_FIXTURE_HELPER = (guarded: boolean): string => `
import { useFixture } from "./fixture-helper.ts";
import { describeOnEmulator, useAppSession } from "./app-session.ts";

${
  guarded
    ? 'describeOnEmulator("a spec", () => { useFixture(); });'
    : "const appSession = useAppSession();\nuseFixture();"
}
`;

const FIXTURE_FILES = {
  "fixture-helper.ts": FIXTURE_HELPER,
  "fixture-remover.ts": FIXTURE_THAT_REMOVES,
  "settings.ts": "export const adbShell = async () => {};",
};

function violationsIn(
  spec: string,
  extra: Readonly<Record<string, string>> = {},
): string[] {
  const files = new Map([
    ["helper.ts", WRITING_HELPER],
    ["app-session.ts", ""],
    ["a.android.e2e.ts", spec],
    ...Object.entries(extra),
  ]);
  return unguardedSpecs(files).map(({ file }) => file);
}

test("accepts a spec that writes when everything sits inside the emulator-only helper", () => {
  expect(violationsIn(GUARDED_SPEC)).toEqual([]);
});

test("rejects a spec that writes through an imported helper and runs on a phone", () => {
  expect(violationsIn(WRITES_THROUGH_AN_IMPORTED_HELPER)).toEqual([
    "a.android.e2e.ts",
  ]);
});

test("rejects a spec with a hook outside the emulator-only helper", () => {
  expect(violationsIn(HOOK_OUTSIDE_THE_HELPER)).toEqual(["a.android.e2e.ts"]);
});

test("rejects a spec that only mentions the emulator-only helper", () => {
  expect(violationsIn(ONLY_NAMES_THE_HELPER)).toEqual(["a.android.e2e.ts"]);
});

test("rejects a spec that clears or deletes with split arguments or template strings", () => {
  expect(violationsIn(SPLIT_ARGUMENTS)).toEqual(["a.android.e2e.ts"]);
});

test("leaves a spec alone that holds nothing it could change", () => {
  expect(violationsIn(HARMLESS)).toEqual([]);
});

test("ignores specs that run on other platforms", () => {
  const files = new Map([
    ["helper.ts", WRITING_HELPER],
    ["a.desktop.e2e.ts", WRITES_THROUGH_AN_IMPORTED_HELPER],
    ["b.ios.e2e.ts", WRITES_THROUGH_AN_IMPORTED_HELPER],
  ]);

  expect(unguardedSpecs(files)).toEqual([]);
});

test("rejects a spec that reaches a removal two imports away and sits outside the emulator-only helper", () => {
  expect(violationsIn(USES_THE_FIXTURE_HELPER(false), FIXTURE_FILES)).toEqual([
    "a.android.e2e.ts",
  ]);
});

test("accepts a spec that reaches a removal two imports away inside the emulator-only helper", () => {
  expect(violationsIn(USES_THE_FIXTURE_HELPER(true), FIXTURE_FILES)).toEqual(
    [],
  );
});

test("follows imports that loop back without running forever", () => {
  expect(
    violationsIn(USES_THE_FIXTURE_HELPER(false), {
      ...FIXTURE_FILES,
      "fixture-remover.ts": `${FIXTURE_THAT_REMOVES}\nimport "./fixture-cycle.ts";`,
      "fixture-cycle.ts": FIXTURE_HELPER_CYCLE,
    }),
  ).toEqual(["a.android.e2e.ts"]);
});

test("the guard covers every spec that uses the sample library on a phone", () => {
  const files = new Map(
    readdirSync(SPECS)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => [file, readFileSync(`${SPECS}${file}`, "utf8")] as const),
  );
  const considered = new Set(specsConsidered(files));

  expect([...considered]).toEqual(
    expect.arrayContaining([
      "series.android.e2e.ts",
      "continue-reading-shortcut.android.e2e.ts",
      "folder-access-lost.android.e2e.ts",
    ]),
  );
});

const BARREL = `export * from "./fixture-remover.ts";`;

const SPEC_AFTER_A_BARREL = `
import { removeFixture } from "./barrel.ts";
import { useAppSession } from "./app-session.ts";

const appSession = useAppSession();
test("works", () => removeFixture("x"));
`;

const SPEC_WITH_A_DYNAMIC_IMPORT = `
import { useAppSession } from "./app-session.ts";

const appSession = useAppSession();
test("works", async () => {
  const { removeFixture } = await import("./fixture-remover.ts");
  await removeFixture("x");
});
`;

const SPEC_IN_A_FOLDER = `
import { removeFixture } from "../fixture-remover.ts";
import { useAppSession } from "../app-session.ts";

const appSession = useAppSession();
test("works", () => removeFixture("x"));
`;

const HARMLESS_HELPER = `
import { mkdir } from "node:fs/promises";

export const items: string[] = [];
export async function collect(x: string): Promise<void> {
  items.push(x);
  await mkdir(x);
}
`;

const SPEC_USING_A_HARMLESS_HELPER = `
import { collect } from "./harmless.ts";
import { useAppSession } from "./app-session.ts";

const appSession = useAppSession();
test("works", () => collect("x"));
`;

const SPEC_REMOVING_WITHOUT_A_FLAG = `
import { adbShell } from "./settings.ts";
import { useAppSession } from "./app-session.ts";

const appSession = useAppSession();
test("works", async () => {
  await adbShell("rm", "/sdcard/x");
});
`;

test("rejects a spec that reaches a removal through a re-exporting barrel", () => {
  expect(
    violationsIn(SPEC_AFTER_A_BARREL, {
      ...FIXTURE_FILES,
      "barrel.ts": BARREL,
    }),
  ).toEqual(["a.android.e2e.ts"]);
});

test("rejects a spec that reaches a removal through a dynamic import", () => {
  expect(violationsIn(SPEC_WITH_A_DYNAMIC_IMPORT, FIXTURE_FILES)).toEqual([
    "a.android.e2e.ts",
  ]);
});

test("follows imports that climb out of a folder", () => {
  const files = new Map([
    ["fixture-remover.ts", FIXTURE_THAT_REMOVES],
    ["settings.ts", "export const adbShell = async () => {};"],
    ["app-session.ts", ""],
    ["specs/a.android.e2e.ts", SPEC_IN_A_FOLDER],
  ]);

  expect(unguardedSpecs(files).map(({ file }) => file)).toEqual([
    "specs/a.android.e2e.ts",
  ]);
});

test("throws, naming the file and the import, when a local import was not read", () => {
  expect(() =>
    violationsIn(
      'import { gone } from "./missing.ts";\nconst appSession = useAppSession();',
    ),
  ).toThrow(/a\.android\.e2e\.ts.*\.\/missing\.ts/);
});

test("lets a type-only import of a file the guard did not read pass", () => {
  expect(
    violationsIn('import type { Shape } from "../../src/shape.ts";\n'),
  ).toEqual([]);
});

test("does not take an array push or Node's mkdir for a command on the phone", () => {
  expect(
    violationsIn(SPEC_USING_A_HARMLESS_HELPER, {
      "harmless.ts": HARMLESS_HELPER,
    }),
  ).toEqual([]);
});

test("takes rm without a flag, cp and touch for commands on the phone", () => {
  for (const command of ["rm", "cp", "touch"]) {
    expect(
      violationsIn(
        SPEC_REMOVING_WITHOUT_A_FLAG.replace('"rm"', `"${command}"`),
        {
          "settings.ts": "export const adbShell = async () => {};",
        },
      ),
    ).toEqual(["a.android.e2e.ts"]);
  }
});

test("takes a change to the phone's cards for a command on the phone, but not a look at them", () => {
  const spec = (...command: string[]) =>
    new Map([
      [
        "card.android.e2e.ts",
        `test("works", () => adbShell(${command.map((word) => JSON.stringify(word)).join(", ")}));`,
      ],
    ]);

  expect(specsConsidered(spec("sm", "unmount", "public:7,1"))).toHaveLength(1);
  expect(specsConsidered(spec("sm", "partition", "disk:7,0"))).toHaveLength(1);
  expect(specsConsidered(spec("sm", "list-volumes", "public"))).toEqual([]);
});

test("every android spec that could change what a phone holds runs only on an emulator", () => {
  const files = new Map(
    readdirSync(SPECS)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => [file, readFileSync(`${SPECS}${file}`, "utf8")] as const),
  );

  expect(unguardedSpecs(files)).toEqual([]);
});
