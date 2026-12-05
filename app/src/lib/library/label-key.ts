const RUNS_OF_SPACE = /\s+/gu;

export function labelKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFKC")
    .trim()
    .replace(RUNS_OF_SPACE, " ");
}
