import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const SPECS = fileURLToPath(new URL(".", import.meta.url));
const ONLY_ON_OTHER_PLATFORMS = /\.(desktop|ios)\.e2e\.ts$/;
const CHANGES_WHAT_A_PHONE_HOLDS =
  /run-as|pm clear|clearApp|locksettings|"install"|appium:app"/;

function androidSpecs(): string[] {
  return readdirSync(SPECS).filter(
    (file) => file.endsWith(".e2e.ts") && !ONLY_ON_OTHER_PLATFORMS.test(file),
  );
}

test("specs that write into the app's data, change the lock or install the build run only on an emulator", () => {
  const unguarded = androidSpecs().filter((file) => {
    const text = readFileSync(`${SPECS}${file}`, "utf8");
    return (
      CHANGES_WHAT_A_PHONE_HOLDS.test(text) &&
      !text.includes("useEmulatorAppSession")
    );
  });

  expect(unguarded).toEqual([]);
});

test("finds the specs that must run only on an emulator", () => {
  const guarded = androidSpecs().filter((file) =>
    readFileSync(`${SPECS}${file}`, "utf8").includes("useEmulatorAppSession"),
  );

  expect(guarded).toEqual([
    "app-lock.android.e2e.ts",
    "lock-cover.android.e2e.ts",
    "scheduled-rescans.android.slow.e2e.ts",
    "starting-theme.android.e2e.ts",
  ]);
});
