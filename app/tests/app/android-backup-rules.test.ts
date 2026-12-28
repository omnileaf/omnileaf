import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { expect, test } from "vitest";

import {
  LEFT_BEHIND_ON_TRANSFER,
  PREFERENCES_CARRIED_ON_TRANSFER,
  sourceFilesIn,
  storesOpenedIn,
  undecidedStores,
} from "./android-backup-rules.ts";

const ANDROID_MAIN = resolve(
  import.meta.dirname,
  "../../src-tauri/gen/android/app/src/main",
);
const MANIFEST = join(ANDROID_MAIN, "AndroidManifest.xml");
const RULES = join(ANDROID_MAIN, "res/xml/data_extraction_rules.xml");
const KOTLIN_SOURCES = [
  join(ANDROID_MAIN, "java"),
  resolve(
    import.meta.dirname,
    "../../../crates/omnileaf-folder-access/android/src/main/java",
  ),
];

const EVERY_DOMAIN = [
  "root",
  "file",
  "database",
  "sharedpref",
  "external",
  "device_root",
  "device_file",
  "device_database",
  "device_sharedpref",
];

interface Rule {
  kind: string;
  domain: string;
  path: string;
}

function attributesOf(tag: string): Record<string, string> {
  return Object.fromEntries(
    [...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map((found) => [
      found[1] ?? "",
      found[2] ?? "",
    ]),
  );
}

async function rulesOf(
  section: string,
  opening = "",
): Promise<Rule[] | undefined> {
  const rules = await readFile(RULES, "utf8");
  const body = new RegExp(
    String.raw`<${section}${opening}>([\s\S]*?)</${section}>`,
  ).exec(rules)?.[1];
  if (body === undefined) {
    return undefined;
  }
  return [...body.matchAll(/<(include|exclude)\b([^>]*)\/>/g)].map((found) => {
    const attributes = attributesOf(found[2] ?? "");
    return {
      kind: found[1] ?? "",
      domain: attributes["domain"] ?? "",
      path: attributes["path"] ?? "",
    };
  });
}

function excludingAll(domains: string[]): Rule[] {
  return domains.map((domain) => ({ kind: "exclude", domain, path: "." }));
}

test("the app opts in to Android's backup through its data extraction rules", async () => {
  const manifest = await readFile(MANIFEST, "utf8");
  const application = attributesOf(
    /<application\b([^>]*)>/.exec(manifest)?.[1] ?? "",
  );

  expect(application["android:allowBackup"]).toBe("true");
  expect(application["android:dataExtractionRules"]).toBe(
    "@xml/data_extraction_rules",
  );
  expect(application["android:fullBackupContent"]).toBeUndefined();
});

test("cloud backup takes nothing from any domain", async () => {
  expect(await rulesOf("cloud-backup")).toEqual(excludingAll(EVERY_DOMAIN));
});

test("a transfer to an iPhone takes nothing from any domain", async () => {
  expect(await rulesOf("cross-platform-transfer", ' platform="ios"')).toEqual(
    excludingAll(EVERY_DOMAIN),
  );
});

test("a phone-to-phone transfer leaves behind only what belongs to this phone or install", async () => {
  expect(await rulesOf("device-transfer")).toEqual(
    LEFT_BEHIND_ON_TRANSFER.map((rule) => ({ kind: "exclude", ...rule })),
  );
});

test("every store the app's own Kotlin opens is decided for a phone-to-phone transfer", async () => {
  const sources = await Promise.all(
    (await Promise.all(KOTLIN_SOURCES.map(sourceFilesIn)))
      .flat()
      .map((file) => readFile(file, "utf8")),
  );
  const opened = sources.flatMap(storesOpenedIn);

  expect(undecidedStores(opened)).toEqual([]);
  expect(new Set(opened)).toEqual(
    new Set([
      ...PREFERENCES_CARRIED_ON_TRANSFER,
      "app_lock.xml",
      "backup_notices.xml",
      "update_check.xml",
    ]),
  );
});

test("reads the file each kind of preferences or data store call opens", () => {
  const source = `
    private const val LOCK = "app_lock"
    val PREFERENCES: String = "plugin_states"
    context.getSharedPreferences(LOCK, Context.MODE_PRIVATE)
    activity.getSharedPreferences("PluginPermStates", Activity.MODE_PRIVATE)
    context.getSharedPreferences(PREFERENCES, 0)
    context.getSharedPreferences(nameFromSomewhere(), 0)
    val Context.store by preferencesDataStore(name = "reading")
    DataStoreFactory.create { context.dataStoreFile("history.pb") }
    PreferenceManager.getDefaultSharedPreferences(context)
    activity.getPreferences(Context.MODE_PRIVATE)
  `;

  expect(storesOpenedIn(source)).toEqual([
    "app_lock.xml",
    "PluginPermStates.xml",
    "plugin_states.xml",
    "unresolved nameFromSomewhere().xml",
    "datastore/reading.preferences_pb",
    "datastore/history.pb",
    "getDefaultSharedPreferences call",
    "getPreferences call",
  ]);
  expect(undecidedStores(storesOpenedIn(source))).toEqual([
    "datastore/history.pb",
    "datastore/reading.preferences_pb",
    "getDefaultSharedPreferences call",
    "getPreferences call",
    "plugin_states.xml",
    "unresolved nameFromSomewhere().xml",
  ]);
});
