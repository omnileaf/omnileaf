import { getLocale } from "#lib/paraglide/runtime.js";

export function languageNameOf(language: string): string {
  return (
    new Intl.DisplayNames([getLocale()], { type: "language" }).of(language) ??
    language
  );
}
