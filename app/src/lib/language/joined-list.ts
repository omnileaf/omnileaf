import { getLocale, type Locale } from "#lib/paraglide/runtime.js";

const ENGLISH_WITHOUT_SERIAL_COMMA = "en-GB";

const LIST_LOCALES = {
  en: ENGLISH_WITHOUT_SERIAL_COMMA,
  "en-XA": ENGLISH_WITHOUT_SERIAL_COMMA,
} satisfies Record<Locale, string>;

export function joinedList(items: readonly string[]): string {
  return new Intl.ListFormat(LIST_LOCALES[getLocale()], {
    type: "conjunction",
  }).format(items);
}
