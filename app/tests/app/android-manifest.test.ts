import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { expect, test } from "vitest";

const MANIFEST = resolve(
  import.meta.dirname,
  "../../src-tauri/gen/android/app/src/main/AndroidManifest.xml",
);
const DEBUG_MANIFEST = resolve(
  import.meta.dirname,
  "../../src-tauri/gen/android/app/src/debug/AndroidManifest.xml",
);
const COMIC_EXTENSIONS = ["cbz", "cb7", "cbr"];
const COMIC_MIME_TYPES = [
  "application/vnd.comicbook+zip",
  "application/x-cbz",
  "application/x-cb7",
  "application/vnd.comicbook-rar",
  "application/x-cbr",
];

const GENERIC_RAR_MIME_TYPES = [
  "application/vnd.rar",
  "application/x-rar-compressed",
];

interface IntentFilter {
  action: string;
  mimeTypes: string[];
  pathPatterns: string[];
}

async function readManifest(): Promise<string> {
  return readFile(MANIFEST, "utf8");
}

function attributeValues(filter: string, pattern: RegExp): string[] {
  return [...filter.matchAll(pattern)].map((found) => found[1] ?? "");
}

async function handledConfigChanges(): Promise<string[]> {
  const manifest = await readManifest();
  return (
    /android:configChanges="([^"]*)"/.exec(manifest)?.[1]?.split("|") ?? []
  );
}

function filtersIn(text: string): IntentFilter[] {
  return [...text.matchAll(/<intent-filter>([\s\S]*?)<\/intent-filter>/g)]
    .map((found) => found[1] ?? "")
    .map((filter) => ({
      action:
        attributeValues(filter, /<action android:name="([^"]*)"/g)[0] ?? "",
      mimeTypes: attributeValues(filter, /android:mimeType="([^"]*)"/g),
      pathPatterns: attributeValues(filter, /android:pathPattern="([^"]*)"/g),
    }));
}

async function intentFilters(): Promise<IntentFilter[]> {
  return filtersIn(await readManifest());
}

async function intentFiltersOf(
  element: string,
  name: string,
): Promise<IntentFilter[]> {
  const manifest = await readManifest();
  const escapedName = name.replaceAll(".", String.raw`\.`);
  const withBody = new RegExp(
    String.raw`<${element}\b[^>]*android:name="${escapedName}"[^>]*(?<!/)>([\s\S]*?)</${element}>`,
  );
  return filtersIn(manifest.match(withBody)?.[1] ?? "");
}

async function elementAttributes(
  element: string,
  name: string,
): Promise<Record<string, string> | undefined> {
  const manifest = await readManifest();
  const tags = manifest.matchAll(new RegExp(`<${element}\\b([^>]*)>`, "g"));
  return [...tags]
    .map((tag) =>
      Object.fromEntries(
        [...(tag[1] ?? "").matchAll(/android:(\w+)="([^"]*)"/g)].map(
          (attribute) => [attribute[1] ?? "", attribute[2] ?? ""],
        ),
      ),
    )
    .find((attributes) => attributes["name"] === name);
}

test("offers every comic archive type when a file is opened or shared", async () => {
  const filters = await intentFilters();
  for (const action of [
    "android.intent.action.VIEW",
    "android.intent.action.SEND",
  ]) {
    const offered = filters
      .filter((filter) => filter.action === action)
      .flatMap((filter) => filter.mimeTypes);
    expect(offered).toEqual(expect.arrayContaining(COMIC_MIME_TYPES));
  }
});

test("matches comic archives by file name when a provider reports a generic type", async () => {
  const [byName] = (await intentFilters()).filter(
    (filter) => filter.pathPatterns.length > 0,
  );
  const expected = COMIC_EXTENSIONS.flatMap((extension) => [
    String.raw`.*\\.${extension}`,
    String.raw`.*\\..*\\.${extension}`,
    String.raw`.*\\..*\\..*\\.${extension}`,
  ]);
  expect(byName?.pathPatterns).toEqual(expected);
});

test("offers generic rar types where a provider or a share may report a comic archive that way", async () => {
  const filters = (await intentFilters()).filter(
    (filter) =>
      filter.action === "android.intent.action.SEND" ||
      filter.pathPatterns.length > 0,
  );
  expect(filters).toHaveLength(2);
  for (const filter of filters) {
    expect(filter.mimeTypes).toEqual(
      expect.arrayContaining(GENERIC_RAR_MIME_TYPES),
    );
  }
});

test("declares local network access only for the Android development server", async () => {
  const permissions = /<uses-permission android:name="([^"]*)"/g;
  const main = attributeValues(await readManifest(), permissions);
  const debug = attributeValues(
    await readFile(DEBUG_MANIFEST, "utf8"),
    permissions,
  );

  expect(main).toContain("android.permission.INTERNET");
  expect(main).not.toContain("android.permission.ACCESS_LOCAL_NETWORK");
  expect(debug).toContain("android.permission.ACCESS_LOCAL_NETWORK");
});

test("keeps the daily update check scheduled after the phone restarts", async () => {
  expect(
    await elementAttributes(
      "uses-permission",
      "android.permission.RECEIVE_BOOT_COMPLETED",
    ),
  ).toBeDefined();
});

test("runs the daily update check as a job only the system can start", async () => {
  expect(await elementAttributes("service", ".UpdateCheckJob")).toEqual({
    name: ".UpdateCheckJob",
    permission: "android.permission.BIND_JOB_SERVICE",
    exported: "false",
  });
});

test("keeps the page open when Android's Bold text changes", async () => {
  const handled = await handledConfigChanges();

  expect(handled).toContain("fontWeightAdjustment");
});

test("keeps the page open when Android's font size or display size changes", async () => {
  const handled = await handledConfigChanges();

  expect(handled).toEqual(expect.arrayContaining(["fontScale", "density"]));
});

test("asks for permission before posting update notifications", async () => {
  expect(
    await elementAttributes(
      "uses-permission",
      "android.permission.POST_NOTIFICATIONS",
    ),
  ).toBeDefined();
});

test("answers an update notice only from this app", async () => {
  expect(await elementAttributes("receiver", ".UpdateNoticeReceiver")).toEqual({
    name: ".UpdateNoticeReceiver",
    exported: "false",
  });
});

test("withdraws a stale update notice once the app is updated", async () => {
  expect(
    await elementAttributes("receiver", ".PackageReplacedReceiver"),
  ).toEqual({
    name: ".PackageReplacedReceiver",
    exported: "false",
  });
  const filters = await intentFiltersOf("receiver", ".PackageReplacedReceiver");
  expect(filters.map((filter) => filter.action)).toEqual([
    "android.intent.action.MY_PACKAGE_REPLACED",
  ]);
});

test("keeps backup work going in a service only the app can start, as a transfer of its own data", async () => {
  expect(await elementAttributes("service", ".BackupWorkService")).toEqual({
    name: ".BackupWorkService",
    foregroundServiceType: "dataSync",
    exported: "false",
  });
});

test("asks Android for these permissions and no other", async () => {
  const manifest = await readManifest();
  const asked = attributeValues(
    manifest,
    /<uses-permission android:name="android\.permission\.([^"]*)"/g,
  );

  expect(asked.toSorted()).toEqual([
    "FOREGROUND_SERVICE",
    "FOREGROUND_SERVICE_DATA_SYNC",
    "INTERNET",
    "POST_NOTIFICATIONS",
    "RECEIVE_BOOT_COMPLETED",
    "WAKE_LOCK",
  ]);
});
