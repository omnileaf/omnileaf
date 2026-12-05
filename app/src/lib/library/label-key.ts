const RUNS_OF_SPACE = /\s+/gu;

/** JavaScript has no Unicode case folding, and uppercasing first folds letters such as ß that lowercasing keeps apart. */
function foldCase(text: string): string {
  return text.toUpperCase().toLowerCase();
}

export function labelKey(name: string): string {
  return foldCase(name.normalize("NFKC"))
    .normalize("NFKC")
    .trim()
    .replace(RUNS_OF_SPACE, " ");
}
