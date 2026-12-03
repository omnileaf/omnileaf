import { listLocale } from "./list-locale";

export function unitList(): Intl.ListFormat {
  return new Intl.ListFormat(listLocale(), { type: "unit", style: "short" });
}
