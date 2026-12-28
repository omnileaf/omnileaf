import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { expect, test } from "vitest";

import {
  sourceFilesIn,
  storesOpenedIn,
  undecidedStores,
} from "./android-backup-rules.ts";

const LIBRARIES_IN_THE_BUILD = resolve(
  import.meta.dirname,
  "../../src-tauri/gen/android/tauri.settings.gradle",
);

async function libraryFolders(): Promise<Map<string, string>> {
  const settings = await readFile(LIBRARIES_IN_THE_BUILD, "utf8");
  return new Map(
    [
      ...settings.matchAll(
        /project\('(:[^']+)'\)\.projectDir = new File\("([^"]+)"\)/g,
      ),
    ].map((found) => [found[1] ?? "", found[2] ?? ""]),
  );
}

test("every store a library in the Android build opens is decided for a phone-to-phone transfer", async () => {
  const libraries = await libraryFolders();
  const sources = await Promise.all(
    (
      await Promise.all(
        [...libraries.values()].map((folder) =>
          sourceFilesIn(join(folder, "src/main")),
        ),
      )
    )
      .flat()
      .map((file) => readFile(file, "utf8")),
  );
  const opened = sources.flatMap(storesOpenedIn);

  expect([...libraries.keys()]).toContain(":tauri-android");
  expect(opened).toContain("PluginPermStates.xml");
  expect(undecidedStores(opened)).toEqual([]);
});
