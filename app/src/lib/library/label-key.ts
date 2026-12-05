/** The Unicode White_Space set Rust's split_whitespace uses, which differs from JavaScript's \s by including U+0085 and leaving out U+FEFF. */
const WHITE_SPACE_RUNS =
  /[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/u;
const FOLDED_LETTERS: Readonly<Record<string, string>> = {
  "\u03c2": "\u03c3",
  "\u0345": "\u03b9",
};

/** JavaScript has no Unicode case folding, so a lowercase letter whose uppercase grows, as ß does, takes that uppercase's lowercase, and the final sigma and the combining iota subscript fold to σ and ι. */
function foldLetter(letter: string): string {
  const folded = FOLDED_LETTERS[letter];
  if (folded !== undefined) {
    return folded;
  }
  const upper = letter.toUpperCase();
  return Array.from(upper).length > 1 ? upper.toLowerCase() : letter;
}

function foldCase(text: string): string {
  return Array.from(text.toLowerCase(), foldLetter).join("");
}

export function labelKey(name: string): string {
  return foldCase(name.normalize("NFKC"))
    .normalize("NFKC")
    .split(WHITE_SPACE_RUNS)
    .filter((word) => word !== "")
    .join(" ");
}
