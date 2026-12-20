import { listLocale } from "./list-locale";

export function joinedList(items: readonly string[]): string {
  return new Intl.ListFormat(listLocale(), { type: "conjunction" }).format(
    items,
  );
}
