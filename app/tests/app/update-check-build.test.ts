import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { expect, test } from "vitest";

const WORKFLOWS = resolve(import.meta.dirname, "../../../.github/workflows");
const ANDROID_BUILD_SCRIPT = resolve(
  import.meta.dirname,
  "../../src-tauri/gen/android/app/build.gradle.kts",
);
const STEP_START = /\n {6}- /;

interface AndroidBuildStep {
  readonly hasCargoFeature: boolean;
  readonly turnsKotlinFlagOn: boolean;
}

async function androidBuildStepsIn(workflow: string): Promise<string[]> {
  const steps = await readFile(resolve(WORKFLOWS, workflow), "utf8");
  return steps
    .split(STEP_START)
    .filter((step) => step.includes("tauri android build"));
}

async function androidBuildSteps(): Promise<AndroidBuildStep[]> {
  const steps = await androidBuildStepsIn("release.yml");
  return steps.map((step) => ({
    hasCargoFeature: /--features[^\n]*\bupdate-check\b/.test(step),
    turnsKotlinFlagOn: /\n\s+OMNILEAF_UPDATE_CHECK: "?on"?\n/.test(`${step}\n`),
  }));
}

function environmentAndCommand(step: string): string {
  return step
    .slice(step.indexOf("env:"))
    .trim()
    .split("\n")
    .slice(0, 3)
    .join("\n");
}

test("turns the Kotlin update check on exactly where the release builds the APK with the cargo feature", async () => {
  const steps = await androidBuildSteps();

  expect(steps).toEqual([{ hasCargoFeature: true, turnsKotlinFlagOn: true }]);
});

test("the nightly release check builds what the release builds, and the emulator's ABI", async () => {
  const [released = ""] = await androidBuildStepsIn("release.yml");
  const nightly = await androidBuildStepsIn("nightly.yml");
  const nightlyReleases = nightly.filter((step) => !step.includes("--debug"));

  expect(nightlyReleases.map(environmentAndCommand)).toEqual([
    environmentAndCommand(released).replace(
      "aarch64 armv7",
      "aarch64 armv7 x86_64",
    ),
  ]);
});

test("reads the Kotlin update check flag from the release's environment", async () => {
  const script = await readFile(ANDROID_BUILD_SCRIPT, "utf8");

  expect(script).toMatch(
    /isBuiltWithUpdateCheck = providers\.environmentVariable\("OMNILEAF_UPDATE_CHECK"\)\.orNull == "on"[\s\S]*buildConfigField\("boolean", "UPDATE_CHECK", isBuiltWithUpdateCheck\.toString\(\)\)/,
  );
});
