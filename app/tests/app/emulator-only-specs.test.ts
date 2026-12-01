import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { unguardedSpecs } from "./emulator-only-specs.ts";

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

test("every android spec that could change what a phone holds runs only on an emulator", () => {
  const files = new Map(
    readdirSync(SPECS)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => [file, readFileSync(`${SPECS}${file}`, "utf8")] as const),
  );

  expect(unguardedSpecs(files)).toEqual([]);
});
