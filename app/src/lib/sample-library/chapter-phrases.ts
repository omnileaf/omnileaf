import { TRIGRAM_CHARS } from "./closest-words.ts";

/** The English part of the engine's little words, the sample library's titles being English. */
const LITTLE_WORDS: ReadonlySet<string> = new Set([
  "and",
  "are",
  "but",
  "for",
  "from",
  "into",
  "that",
  "the",
  "was",
  "with",
]);

const NUMBER_EXPRESSION = String.raw`(?:(?:volume|vol|chapter|ch|part)\b\.?\s*)?\d+(?:\.\d+)?`;
const NUMBER_AT_THE_START = new RegExp(
  String.raw`^${NUMBER_EXPRESSION}(?:[^\p{L}\p{N}]+|$)`,
  "iu",
);
const NUMBER_AT_THE_END = new RegExp(
  String.raw`[^\p{L}\p{N}]+${NUMBER_EXPRESSION}$`,
  "iu",
);

function isShorterThanATrigram(text: string): boolean {
  return Array.from(text).length < TRIGRAM_CHARS;
}

export function phrasesOf(text: string): readonly string[] | null {
  const words = text.split(/\s+/u).filter((word) => word !== "");
  if (isShorterThanATrigram(words.join(" "))) {
    return null;
  }
  const phrases: string[][] = [];
  for (const word of words) {
    const last = phrases.at(-1);
    if (
      last !== undefined &&
      (isShorterThanATrigram(word) || isShorterThanATrigram(last.join(" ")))
    ) {
      last.push(word);
    } else {
      phrases.push([word]);
    }
  }
  return phrases.map((phrase) => phrase.join(" "));
}

/** The words of a chapter's title, or of a search for one, beyond the number at its start or its end. */
export function wordsBeyondANumber(title: string): string {
  return title
    .trim()
    .replace(NUMBER_AT_THE_START, "")
    .replace(NUMBER_AT_THE_END, "");
}

function isLittle(word: string): boolean {
  return LITTLE_WORDS.has(
    word.toLowerCase().replaceAll(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""),
  );
}

/** The phrases to look for in chapters' titles, or `null` for text that says nothing of one: a number alone, or little and short words alone. */
export function chapterTitlePhrasesOf(text: string): readonly string[] | null {
  const words = wordsBeyondANumber(text);
  const saysSomething = words
    .split(/\s+/u)
    .some((word) => !isShorterThanATrigram(word) && !isLittle(word));
  return saysSomething ? phrasesOf(words) : null;
}
