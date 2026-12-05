const RUNS_OF_SPACE = /\s+/gu;
const FINAL_SIGMA = "ς";
const SIGMA = "σ";

/** JavaScript has no Unicode case folding, so a lowercase letter whose uppercase grows, as ß does, takes that uppercase's lowercase, and the final sigma folds to sigma. */
function foldLetter(letter: string): string {
  if (letter === FINAL_SIGMA) {
    return SIGMA;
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
    .trim()
    .replace(RUNS_OF_SPACE, " ");
}
