import { ANDROID_TEST_APP_ID } from "./android-settings.ts";

/** Android's ShortcutInfo dump includes the owning package and short label on each record. */
const SHORTCUT_RECORD =
  /^\s*ShortcutInfo \{id=[^\r\n]*?(?:, |\r?\n[ \t]+)packageName=([^,\r\n]+)(?:, |\r?\n[ \t]+)activity=[^,\r\n]+(?:, |\r?\n[ \t]+)shortLabel=([^\r\n]*?), resId=/gm;

export function hasTestShortcutLabels(
  dump: string,
  labels: readonly string[],
): boolean {
  const published = new Set(
    [...dump.matchAll(SHORTCUT_RECORD)]
      .filter(([, publisher]) => publisher === ANDROID_TEST_APP_ID)
      .map(([, , label]) => label),
  );
  return labels.every((label) => published.has(label));
}
