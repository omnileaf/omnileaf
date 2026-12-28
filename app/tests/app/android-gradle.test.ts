import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import { expect, test } from "vitest";

import { ANDROID_TEST_APK } from "./android-apk.ts";
import { ANDROID_TEST_APP_ID } from "./android-settings.ts";

const ANDROID_TEST_BUILD = "OMNILEAF_ANDROID_TEST_BUILD";
const TEST_LAUNCHER_LABEL = "Omnileaf Test";
const RELEASE_TEST_MANIFEST = "src/releaseTest/AndroidManifest.xml";
const TEST_ONLY_SOURCES = "src/appTest/";
const ONLY_IN_TEST_BUILDS = /if \(isAppTestBuild\) \{[^{}]*\}/gu;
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

test("a release test build keeps the shipping build type and only lets the harness in through its manifest", async () => {
  const gradle = await readFile(`${ANDROID_PROJECT}/build.gradle.kts`, "utf8");
  const overlay = await readFile(
    `${ANDROID_PROJECT}/${RELEASE_TEST_MANIFEST}`,
    "utf8",
  );
  const shipped = await readFile(
    `${ANDROID_PROJECT}/src/main/AndroidManifest.xml`,
    "utf8",
  );

  expect(gradle).toMatch(
    new RegExp(
      `if \\(isAppTestBuild\\) \\{\\s+variant\\.sources\\.manifests\\.addStaticManifestFile\\("${RELEASE_TEST_MANIFEST.replaceAll(".", "\\.")}"\\)`,
    ),
  );
  expect(gradle.match(/isDebuggable = true/g)).toHaveLength(1);
  expect(overlay).toContain('android:debuggable="true"');
  expect(shipped).not.toContain("android:debuggable");
});

test("what only the device tests need is left out of every build but the test one", async () => {
  const gradle = await readFile(`${ANDROID_PROJECT}/build.gradle.kts`, "utf8");
  const inTestBuilds = (gradle.match(ONLY_IN_TEST_BUILDS) ?? []).join("");

  expect(inTestBuilds.split(TEST_ONLY_SOURCES)).toHaveLength(3);
  expect(gradle.split(TEST_ONLY_SOURCES)).toHaveLength(3);
});
