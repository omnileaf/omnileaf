import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import { expect, test } from "vitest";

import { ANDROID_TEST_APK } from "./android-apk.ts";
import { ANDROID_TEST_APP_ID } from "./android-settings.ts";

const ANDROID_TEST_BUILD = "OMNILEAF_ANDROID_TEST_BUILD";
const TEST_LAUNCHER_LABEL = "Omnileaf Test";
const ANDROID_PROJECT = resolve(
  import.meta.dirname,
  "../../src-tauri/gen/android/app",
);

function quoted(value: string): string {
  return `"${value}"`;
}

test("the Gradle file builds the test ID, reads the variable and exports to the path the harness installs from", async () => {
  const gradle = await readFile(`${ANDROID_PROJECT}/build.gradle.kts`, "utf8");

  expect(
    [
      ANDROID_TEST_APP_ID,
      ANDROID_TEST_BUILD,
      basename(dirname(ANDROID_TEST_APK)),
      basename(ANDROID_TEST_APK),
    ].filter((value) => !gradle.includes(quoted(value))),
  ).toEqual([]);
});

test("the test build is labelled apart from the shipping app", async () => {
  const gradle = await readFile(`${ANDROID_PROJECT}/build.gradle.kts`, "utf8");
  const manifest = await readFile(
    `${ANDROID_PROJECT}/src/main/AndroidManifest.xml`,
    "utf8",
  );

  expect(gradle).toContain(quoted(TEST_LAUNCHER_LABEL));
  expect(manifest).not.toMatch(/android:label="@string\//);
});
