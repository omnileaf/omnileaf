import { getLocale } from "#lib/paraglide/runtime.js";

function systemLocale(): string {
  return new Intl.DateTimeFormat().resolvedOptions().locale;
}

/** The app's language in the device's region, so a date reads in the screen's language in its region's order; `Intl` falls back to the language alone for a pairing it doesn't know. */
export function dateLocale(
  language: string = getLocale(),
  device: string = systemLocale(),
): string {
  const { region } = new Intl.Locale(device).maximize();
  return new Intl.Locale(
    language,
    region === undefined ? {} : { region },
  ).toString();
}
