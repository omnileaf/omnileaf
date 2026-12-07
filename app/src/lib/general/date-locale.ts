import { getLocale } from "#lib/paraglide/runtime.js";

const DAY_FIRST_FORMS: Readonly<Record<string, string>> = { en: "en-001" };
const SOME_DAY = Date.UTC(2026, 11, 7);

function systemLocale(): string {
  return new Intl.DateTimeFormat().resolvedOptions().locale;
}

function writesDayFirst(locale: string): boolean {
  const order = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "numeric",
    timeZone: "UTC",
  })
    .formatToParts(SOME_DAY)
    .map(({ type }) => type);
  return order.indexOf("day") < order.indexOf("month");
}

/** The app's language in the device's region, or, where the runtime has no such pair, the language alone in the device's day and month order. */
export function dateLocale(
  language: string = getLocale(),
  device: string = systemLocale(),
): string {
  const { region } = new Intl.Locale(device).maximize();
  const paired = new Intl.Locale(
    language,
    region === undefined ? {} : { region },
  ).toString();
  const resolved = new Intl.DateTimeFormat(paired).resolvedOptions().locale;
  if (new Intl.Locale(resolved).region === region) {
    return paired;
  }
  const { language: base } = new Intl.Locale(language);
  return writesDayFirst(device) ? (DAY_FIRST_FORMS[base] ?? base) : base;
}
