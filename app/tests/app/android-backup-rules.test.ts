import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { expect, test } from "vitest";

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

const LEFT_BEHIND_ON_TRANSFER = [
  { domain: "root", path: "crash-report.json" },
  { domain: "root", path: "app_webview/pref_store" },
  { domain: "root", path: "app_webview/variations_seed" },
  { domain: "root", path: "app_webview/variations_seed_new" },
  { domain: "root", path: "app_webview/variations_stamp" },
  { domain: "root", path: "app_webview/webview_data.lock" },
  { domain: "file", path: "profileInstalled" },
  { domain: "sharedpref", path: "app_lock.xml" },
  { domain: "sharedpref", path: "update_check.xml" },
  { domain: "sharedpref", path: "WebViewChromiumPrefs.xml" },
  { domain: "sharedpref", path: "AwOriginVisitLoggerPrefs.xml" },
];

const OWN_PREFERENCES_CARRIED_ON_TRANSFER = ["starting_theme.xml"];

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

async function kotlinFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".kt"))
    .map((entry) => join(entry.parentPath, entry.name));
}

/** Names each preferences file a Kotlin source opens, or the unresolved argument so the test fails until it is decided. */
function preferencesOpenedIn(source: string): string[] {
  return [...source.matchAll(/getSharedPreferences\(\s*([^,]+),/g)].map(
    (found) => {
      const argument = (found[1] ?? "").trim();
      const literal = /^"([^"]+)"$/.exec(argument)?.[1];
      const constant = new RegExp(
        String.raw`const val ${argument} = "([^"]+)"`,
      ).exec(source)?.[1];
      return `${literal ?? constant ?? argument}.xml`;
    },
  );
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

test("every preferences file the app opens is decided for a phone-to-phone transfer", async () => {
  const sources = await Promise.all(
    (await Promise.all(KOTLIN_SOURCES.map(kotlinFiles)))
      .flat()
      .map((file) => readFile(file, "utf8")),
  );
  const opened = new Set(sources.flatMap(preferencesOpenedIn));
  const decided = new Set([
    ...OWN_PREFERENCES_CARRIED_ON_TRANSFER,
    ...LEFT_BEHIND_ON_TRANSFER.filter(
      (rule) => rule.domain === "sharedpref",
    ).map((rule) => rule.path),
  ]);

  expect([...opened].filter((name) => !decided.has(name))).toEqual([]);
  expect(opened).toEqual(
    new Set([
      ...OWN_PREFERENCES_CARRIED_ON_TRANSFER,
      "app_lock.xml",
      "update_check.xml",
    ]),
  );
});
