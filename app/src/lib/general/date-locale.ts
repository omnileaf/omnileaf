/** The device's own locale, which sets a date's day and month order whatever language the app shows. */
export function dateLocale(): string {
  return new Intl.DateTimeFormat().resolvedOptions().locale;
}
