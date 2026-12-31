import { getLocale } from "#lib/paraglide/runtime.js";

export interface NumberInWords {
  readonly before: string;
  readonly number: string;
  readonly after: string;
}

export function numberInWords(words: string, count: number): NumberInWords {
  const number = new Intl.NumberFormat(getLocale()).format(count);
  const start = words.indexOf(number);
  return start === -1
    ? { before: words, number: "", after: "" }
    : {
        before: words.slice(0, start),
        number,
        after: words.slice(start + number.length),
      };
}
