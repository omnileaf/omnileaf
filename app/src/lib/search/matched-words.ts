export interface TitlePart {
  readonly text: string;
  readonly isMatch: boolean;
}

const SHORTEST_ALONE = 3;
const COMBINING_MARK = /^\p{M}$/u;

interface FoldedText {
  readonly letters: readonly string[];
  readonly offsets: readonly number[];
}

/** Lowers each letter alone and keeps one whose lower case is longer, as SQLite's full-text index folds a title, so every letter keeps its place. */
function foldEachLetter(text: string): FoldedText {
  const letters: string[] = [];
  const offsets: number[] = [];
  let offset = 0;
  for (const letter of text) {
    const lower = letter.toLowerCase();
    letters.push(Array.from(lower).length === 1 ? lower : letter);
    offsets.push(offset);
    offset += letter.length;
  }
  offsets.push(offset);
  return { letters, offsets };
}

function isShort(text: string): boolean {
  return Array.from(text).length < SHORTEST_ALONE;
}

function searchedPhrases(typed: string): string[] {
  const phrases: string[] = [];
  for (const word of typed.split(/\s+/u).filter((one) => one !== "")) {
    const last = phrases.at(-1);
    if (last !== undefined && (isShort(word) || isShort(last))) {
      phrases[phrases.length - 1] = `${last} ${word}`;
    } else {
      phrases.push(word);
    }
  }
  return phrases;
}

function startsAt(
  title: readonly string[],
  phrase: readonly string[],
  at: number,
): boolean {
  return phrase.every((letter, index) => title[at + index] === letter);
}

function matchedLetters(title: FoldedText, typed: string): boolean[] {
  const marked = title.letters.map(() => false);
  for (const phrase of searchedPhrases(typed)) {
    const letters = foldEachLetter(phrase).letters;
    for (let at = 0; at + letters.length <= title.letters.length; at += 1) {
      if (startsAt(title.letters, letters, at)) {
        marked.fill(true, at, at + letters.length);
      }
    }
  }
  return marked.map((isMarked, index) =>
    index > 0 && COMBINING_MARK.test(title.letters[index] ?? "")
      ? findBase(marked, title.letters, index)
      : isMarked,
  );
}

function findBase(
  marked: readonly boolean[],
  letters: readonly string[],
  index: number,
): boolean {
  let base = index - 1;
  while (base > 0 && COMBINING_MARK.test(letters[base] ?? "")) {
    base -= 1;
  }
  return marked[base] ?? false;
}

/** Splits a title into the runs the search matched and the runs between them. */
export function matchedWords(title: string, typed: string): TitlePart[] {
  const folded = foldEachLetter(title);
  const marked = matchedLetters(folded, typed);
  const parts: TitlePart[] = [];
  let start = 0;
  for (let index = 1; index <= marked.length; index += 1) {
    if (index === marked.length || marked[index] !== marked[start]) {
      parts.push({
        text: title.slice(folded.offsets[start], folded.offsets[index]),
        isMatch: marked[start] ?? false,
      });
      start = index;
    }
  }
  return parts.length > 0 ? parts : [{ text: title, isMatch: false }];
}
