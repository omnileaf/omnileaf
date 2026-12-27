import { readdir } from "node:fs/promises";
import { join } from "node:path";

export interface TransferExclusion {
  readonly domain: string;
  readonly path: string;
}

export const LEFT_BEHIND_ON_TRANSFER: readonly TransferExclusion[] = [
  { domain: "root", path: "crash-report.json" },
  { domain: "root", path: "app_webview/pref_store" },
  { domain: "root", path: "app_webview/variations_seed" },
  { domain: "root", path: "app_webview/variations_seed_new" },
  { domain: "root", path: "app_webview/variations_stamp" },
  { domain: "root", path: "app_webview/webview_data.lock" },
  { domain: "root", path: "app_webview/last-exit-info" },
  { domain: "file", path: "profileInstalled" },
  { domain: "sharedpref", path: "app_lock.xml" },
  { domain: "sharedpref", path: "backup_notices.xml" },
  { domain: "sharedpref", path: "update_check.xml" },
  { domain: "sharedpref", path: "PluginPermStates.xml" },
  { domain: "sharedpref", path: "WebViewChromiumPrefs.xml" },
  { domain: "sharedpref", path: "AwOriginVisitLoggerPrefs.xml" },
];

export const PREFERENCES_CARRIED_ON_TRANSFER: readonly string[] = [
  "starting_theme.xml",
];

const OPENS_NAMED_PREFERENCES = /getSharedPreferences\(\s*([^,]+?)\s*,/g;
const OPENS_NAMED_DATA_STORE =
  /preferencesDataStore\(\s*(?:name\s*=\s*)?([^,)]+)/g;
const OPENS_DATA_STORE_FILE = /dataStoreFile\(\s*([^,)]+)\)/g;
const OPENS_UNNAMED_PREFERENCES =
  /\b(getDefaultSharedPreferences|getPreferences)\(/g;

function nameOf(argument: string, source: string): string {
  const trimmed = argument.trim();
  const literal = /^"([^"]+)"$/.exec(trimmed)?.[1];
  const constant = /^\w+$/.test(trimmed)
    ? new RegExp(
        String.raw`\b${trimmed}\s*(?::\s*String\s*)?=\s*"([^"]+)"`,
      ).exec(source)?.[1]
    : undefined;
  return literal ?? constant ?? `unresolved ${trimmed}`;
}

/** Names the stores a Kotlin or Java source opens as they sit in the app's data folder, or the call itself when its file name can't be read from the source. */
export function storesOpenedIn(source: string): string[] {
  return [
    ...[...source.matchAll(OPENS_NAMED_PREFERENCES)].map(
      (found) => `${nameOf(found[1] ?? "", source)}.xml`,
    ),
    ...[...source.matchAll(OPENS_NAMED_DATA_STORE)].map(
      (found) => `datastore/${nameOf(found[1] ?? "", source)}.preferences_pb`,
    ),
    ...[...source.matchAll(OPENS_DATA_STORE_FILE)].map(
      (found) => `datastore/${nameOf(found[1] ?? "", source)}`,
    ),
    ...[...source.matchAll(OPENS_UNNAMED_PREFERENCES)].map(
      (found) => `${found[1] ?? ""} call`,
    ),
  ];
}

export function undecidedStores(opened: Iterable<string>): string[] {
  const decided = new Set([
    ...PREFERENCES_CARRIED_ON_TRANSFER,
    ...LEFT_BEHIND_ON_TRANSFER.filter(
      (rule) => rule.domain === "sharedpref",
    ).map((rule) => rule.path),
  ]);
  return [...new Set(opened)].filter((name) => !decided.has(name)).sort();
}

export async function sourceFilesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter(
      (entry) =>
        entry.isFile() &&
        (entry.name.endsWith(".kt") || entry.name.endsWith(".java")),
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}
